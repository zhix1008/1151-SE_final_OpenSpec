import { randomUUID } from 'node:crypto';
import ExcelJS from 'exceljs';
import { fromMarkdown } from 'mdast-util-from-markdown';
import yauzl from 'yauzl';
import { ensure, HttpError } from '../errors.js';
import { textPrompt } from './text-prompt.js';
export type Locator = { kind:'text'; start:number; end:number } | {kind:'cell';sheet:string;address:string;start?:number;end?:number;promptAddress?:string};
export interface ParsedQuestion { id:string;label:string;prompt:string;locator:Locator;groupKey:string; }
export interface ParsedDocument { format:'txt'|'md'|'xlsx'|'google'; questions:ParsedQuestion[]; sheets:string[]; warnings:string[]; }
export const limits={fileBytes:10*1024*1024,expandedBytes:50*1024*1024,questions:200,cells:100000};
const subquestionMarker=/^[（(](\d+)[）)]$/;
export function blanks(text:string,markdown=false) {
 const excluded:{start:number;end:number}[]=[];
 if(markdown) {
  const visit=(node:any)=>{if(['code','inlineCode','thematicBreak','html'].includes(node.type)&&node.position){excluded.push({start:node.position.start.offset,end:node.position.end.offset});return;}node.children?.forEach(visit);};
  visit(fromMarkdown(text));
 }
 const result:{start:number;end:number}[]=[];
 for(const match of text.matchAll(/_{3,}/g)){
  const start=match.index,end=start+match[0].length;
  let backslashes=0;for(let j=start-1;j>=0&&text[j]==='\\';j--)backslashes++;
  if(markdown&&(backslashes%2===1||excluded.some(x=>start<x.end&&end>x.start)))continue;
  result.push({start,end});
 }
 return result;
}
export async function checkZip(buffer:Buffer,expandedLimit=limits.expandedBytes) {
 await new Promise<void>((resolve,reject)=>{
  yauzl.fromBuffer(buffer,{lazyEntries:true,validateEntrySizes:true},(error,zip)=>{
   if(error||!zip){reject(new HttpError(400,'INVALID_FILE','XLSX 壓縮檔已損毀'));return;}
   let total=0,count=0,ended=false;
   const fail=(e:unknown)=>{if(ended)return;ended=true;zip.close();reject(e);};
   zip.on('error',()=>fail(new HttpError(400,'INVALID_FILE','XLSX 壓縮內容無效')));
   zip.on('end',()=>{if(!ended){ended=true;resolve();}});
   zip.on('entry',entry=>{
    count++;total+=entry.uncompressedSize;
    if(total>expandedLimit||count>10000){fail(new HttpError(413,'TOO_LARGE','XLSX 解壓大小超過限制'));return;}
    if(entry.fileName.endsWith('/')){zip.readEntry();return;}
    zip.openReadStream(entry,(err,stream)=>{
     if(err||!stream){fail(new HttpError(400,'INVALID_FILE','XLSX 無法解壓'));return;}
     let bytes=0;stream.on('data',chunk=>{bytes+=chunk.length;if(bytes>entry.uncompressedSize||bytes>expandedLimit){stream.destroy();fail(new HttpError(413,'TOO_LARGE','XLSX 解壓大小異常'));}});
     stream.on('error',()=>fail(new HttpError(400,'INVALID_FILE','XLSX 壓縮內容無效')));
     stream.on('end',()=>{if(!ended)zip.readEntry();});
    });
   });zip.readEntry();
  });
 });
}
export interface TableCell {row:number;col:number;address:string;master:string;text:string;formula:boolean;}
export interface TableSheet {name:string;cells:TableCell[];}
export function parseTables(sheets:TableSheet[]):ParsedQuestion[] {
 const result:ParsedQuestion[]=[];
 for(const sheet of sheets){
  const cells=sheet.cells;const byPosition=new Map(cells.map(c=>[c.row+':'+c.col,c]));
  const indexed=new Map<string,ParsedQuestion[]>();
  const local:ParsedQuestion[]=[];
  for(const cell of cells){
   if(cell.address!==cell.master||cell.formula)continue;
   const positions=blanks(cell.text);
   for(const p of positions){
    const q={id:randomUUID(),label:'',prompt:cell.text,locator:{kind:'cell' as const,sheet:sheet.name,address:cell.master,...p},groupKey:randomUUID()};
    local.push(q);indexed.set(cell.master,[...(indexed.get(cell.master)??[]),q]);
   }
  }
  const rows=new Map<number,TableCell[]>();
  for(const cell of cells){
   if(!rows.has(cell.row))rows.set(cell.row,[]);
   if(cell.address===cell.master)rows.get(cell.row)!.push(cell);
  }
  let columns:{number:number;prompt:number;answer:number}|undefined;
  for(const row of [...rows.keys()].sort((a,b)=>a-b)){
   const unique=rows.get(row)!;
   const nc=unique.find(c=>c.text.trim()==='題號'),pc=unique.find(c=>c.text.trim()==='題目'),ac=unique.find(c=>c.text.trim()==='作答');
   if(nc&&pc&&ac){columns={number:nc.col,prompt:pc.col,answer:ac.col};continue;}
   if(!columns)continue;
   const number=byPosition.get(row+':'+columns.number),prompt=byPosition.get(row+':'+columns.prompt);
   if(!number?.text.trim()||!prompt?.text.trim())continue;
   let answer=byPosition.get(row+':'+columns.answer);
   if(!answer)continue;
   const sub=subquestionMarker.exec(answer.text.trim());
   if(sub)answer=byPosition.get(row+':'+(columns.answer+1));
   if(!answer)continue;
   if(answer.formula)continue;
   const groupKey=sheet.name+':'+number.master;
   const existing=indexed.get(answer.master);
   if(existing){for(const q of existing){q.groupKey=groupKey;q.label=sub?.[1]??number.text;q.prompt=prompt.text;}continue;}
   const q:ParsedQuestion={id:randomUUID(),label:sub?.[1]??number.text,prompt:prompt.text,locator:{kind:'cell',sheet:sheet.name,address:answer.master},groupKey};
   local.push(q);indexed.set(answer.master,[q]);
  }
  const position=(q:ParsedQuestion)=>cells.find(c=>c.address===(q.locator as {address:string}).address)!;
  local.sort((a,b)=>position(a).row-position(b).row||position(a).col-position(b).col||((a.locator as any).start??0)-((b.locator as any).start??0));
  result.push(...local);
 }
 result.forEach((q,index)=>{q.label ||= String(index+1);});return result;
}
export function bounds(range:string){
 const match=/^([A-Z]{1,3})([1-9]\d{0,6}):([A-Z]{1,3})([1-9]\d{0,6})$/.exec(range);
 ensure(match,'INVALID_RANGE','請輸入 A1:H20 格式的範圍',400);
 const column=(text:string)=>[...text].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0);
 const [r1,c1,r2,c2]=[Number(match[2]),column(match[1]),Number(match[4]),column(match[3])];
 ensure(r1<=r2&&c1<=c2&&r2<=1048576&&c2<=16384,'INVALID_RANGE','工作表範圍無效',400);
 return {r1,c1,r2,c2};
}
export async function openWorkbook(buffer:Buffer){
 await checkZip(buffer);
 const workbook=new ExcelJS.Workbook();
 try{await workbook.xlsx.load(buffer as any);}catch{throw new HttpError(400,'INVALID_FILE','無法讀取 XLSX 學習單');}
 return workbook;
}
export async function parseDocument(name:string,buffer:Buffer,selectedSheets?:string[],ranges:Record<string,string>={}):Promise<ParsedDocument>{
 ensure(buffer.length>0&&buffer.length<=limits.fileBytes,'TOO_LARGE','檔案必須非空且不超過 10 MiB',413);
 const format=name.split('.').pop()?.toLowerCase();
 ensure(['txt','md','xlsx'].includes(format??''),'UNSUPPORTED_FORMAT','請選擇 .txt、.md 或 .xlsx 檔案',400);
 let questions:ParsedQuestion[]=[];let sheetNames:string[]=[];
 if(format==='xlsx'){
  const workbook=await openWorkbook(buffer);
  sheetNames=workbook.worksheets.map(s=>s.name);
  ensure(!selectedSheets||selectedSheets.every(s=>sheetNames.includes(s)),'INVALID_SHEET','所選工作表不存在',400);
  const tableSheets:TableSheet[]=[];
  for(const name of selectedSheets??sheetNames){
   const sheet=workbook.getWorksheet(name)!;
   const explicitRange=Object.hasOwn(ranges,name);
   const {r1,c1,r2,c2}=explicitRange?bounds(ranges[name]):{r1:1,c1:1,r2:sheet.rowCount,c2:sheet.columnCount};
   ensure((r2-r1+1)*(c2-c1+1)<=limits.cells,'TOO_LARGE','工作表範圍超過限制',413);
   const cells:TableCell[]=[];
   for(let row=r1;row<=r2;row++)for(let col=c1;col<=c2;col++){
    const cell=sheet.getCell(row,col);
    if(Number(cell.master.row)<r1||Number(cell.master.col)<c1)continue;
    const text=cell.master.value==null?'':cell.master.text;
    cells.push({row,col,address:cell.address,master:cell.master.address,text,formula:cell.master.type===ExcelJS.ValueType.Formula});
    if(!explicitRange&&col===c2&&col<16384&&subquestionMarker.test(text.trim())){
     // Excel omits untouched answer cells beyond the last populated column.
     const answer=sheet.getCell(row,col+1);
     cells.push({row,col:col+1,address:answer.address,master:answer.address,text:'',formula:false});
    }
   }tableSheets.push({name,cells});
  }questions=parseTables(tableSheets);
 }else{
  let text:string;try{text=new TextDecoder('utf-8',{fatal:true}).decode(buffer);}catch{throw new HttpError(400,'INVALID_ENCODING','文字檔必須使用 UTF-8');}
  questions=blanks(text,format==='md').map((p,i)=>({id:randomUUID(),label:String(i+1),prompt:textPrompt(text,p.start,p.end),locator:{kind:'text',...p},groupKey:randomUUID()}));
 }
 ensure(questions.length<=limits.questions,'TOO_MANY_QUESTIONS','每個活動最多 200 個小題',400);
 return {format:format as ParsedDocument['format'],questions,sheets:sheetNames,warnings:['請確認所有定位；公式作答格未自動選取。',...(questions.length?[]:['未辨識到小題，請手動新增回填位置後確認。'])]};
}
