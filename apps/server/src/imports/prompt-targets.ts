import ExcelJS from 'exceljs';
import {ensure} from '../errors.js';
import {bounds,type Locator} from './parse.js';

type Question={prompt?:string;locator:Locator};
type Cell={address:string;text:string;formula:boolean};
type Sheet={name:string;cells:Cell[];at:(address:string)=>Cell;contains:(address:string)=>boolean};
export function coordinates(address:string){
 const match=/^([A-Z]{1,3})([1-9]\d*)$/.exec(address);
 ensure(match,'INVALID_MAPPING','題目儲存格格式無效',400);
 const row=Number(match[2]),column=[...match[1]].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0);
 ensure(row<=1048576&&column<=16384,'INVALID_MAPPING','題目儲存格超出範圍',400);
 return {row,column};
}
function address(row:number,column:number){
 let letters='';for(let n=column;n>0;n=Math.floor((n-1)/26))letters=String.fromCharCode(65+(n-1)%26)+letters;
 return letters+row;
}
function inside(location:string,range?:string){
 const {row,column}=coordinates(location);
 if(!range)return true;
 const b=bounds(range);return row>=b.r1&&row<=b.r2&&column>=b.c1&&column<=b.c2;
}
function targets(sheets:Sheet[],questions:Question[]){
 const headers=new Map<Sheet,{row:number;column:number;answerColumn:number}[]>();
 for(const sheet of sheets){
  const rows=new Map<number,{prompts:number[];answers:number[]}>();
  for(const cell of sheet.cells){
   const name=cell.text.trim();if(!['題目','作答'].includes(name)||cell.formula||!sheet.contains(cell.address))continue;
   const {row,column}=coordinates(cell.address),entry=rows.get(row)??{prompts:[],answers:[]};
   entry[name==='題目'?'prompts':'answers'].push(column);rows.set(row,entry);
  }
  const found:{row:number;column:number;answerColumn:number}[]=[];
  for(const [row,entry] of rows)for(const column of entry.prompts){
   const answerColumn=Math.min(...entry.answers.filter(c=>c>column));
   if(Number.isFinite(answerColumn))found.push({row,column,answerColumn});
  }
  headers.set(sheet,found.sort((a,b)=>b.row-a.row||b.column-a.column));
 }
 const answers=new Set(questions.flatMap(q=>q.locator.kind==='cell'?[JSON.stringify([q.locator.sheet,q.locator.address])]:[]));
 const result=new Map<string,{sheet:string;address:string;prompt:string}>();
 for(const q of questions){
  const loc=q.locator;if(loc.kind!=='cell'||q.prompt===undefined)continue;
  const sheet=sheets.find(s=>s.name===loc.sheet);ensure(sheet,'INVALID_MAPPING','題目工作表不存在或未匯入',400);
  let target=loc.promptAddress;
  if(!target){
   const answer=coordinates(loc.address);
   const header=headers.get(sheet)!.find(c=>c.row<answer.row&&c.answerColumn<=answer.column);
   if(!header)continue;
   const answerCell=sheet.at(address(answer.row,header.answerColumn));
   const subquestion=/^[（(]\d+[）)]$/.test(answerCell.text.trim());
   const expected=subquestion?sheet.at(address(answer.row,header.answerColumn+1)):answerCell;
   if(expected.address!==loc.address)continue;
   target=sheet.at(address(answer.row,header.column)).address;
  }
  ensure(sheet.contains(target),'INVALID_MAPPING','題目位置超出匯入範圍',400);
  const cell=sheet.at(target),key=JSON.stringify([loc.sheet,target]);
  ensure(cell.address===target&&!cell.formula,'INVALID_MAPPING','題目位置須為合併區左上角，且不可包含公式',400);
  ensure(!answers.has(key),'INVALID_MAPPING','題目與作答位置不可重疊',400);
  const old=result.get(key);
  ensure(!old||old.prompt===q.prompt,'PROMPT_CONFLICT','共用同一題目儲存格的小題須使用相同題目文字，或指定不同題目位置',400);
  result.set(key,{sheet:loc.sheet,address:target,prompt:q.prompt});
 }
 return [...result.values()];
}
export function xlsxPromptTargets(workbook:ExcelJS.Workbook,questions:Question[],source:any={}){
 const sheets:Sheet[]=workbook.worksheets.filter(s=>!source.sheets||source.sheets.includes(s.name)).map(sheet=>{
  const at=(location:string):Cell=>{const c=sheet.getCell(location).master;return {address:c.address,text:c.value==null?'':c.text,formula:c.type===ExcelJS.ValueType.Formula};};
  const cells:Cell[]=[];
  sheet.eachRow(row=>row.eachCell(cell=>{if(cell.master.address===cell.address)cells.push(at(cell.address));}));
  return {name:sheet.name,cells,at,contains:(location:string)=>inside(location,source.ranges?.[sheet.name])};
 });
 return targets(sheets,questions);
}
export function googlePromptTargets(snapshot:any,questions:Question[],source:any={}){
 const sheets:Sheet[]=(snapshot.sheets??[]).filter((s:any)=>!source.selections||source.selections.some((sel:any)=>sel.sheetId===s.properties.sheetId)).map((sheet:any)=>{
  const entries=new Map<string,Cell>();
  let maxRow=0,maxColumn=0,minRow=Infinity,minColumn=Infinity;
  for(const grid of sheet.data??[])for(const [r,row] of (grid.rowData??[]).entries())for(const [c,cell] of (row.values??[]).entries()){
   const rowNumber=(grid.startRow??0)+r+1,column=(grid.startColumn??0)+c+1,location=address(rowNumber,column),value=cell.userEnteredValue??{};
   entries.set(location,{address:location,text:String(value.stringValue??value.numberValue??value.boolValue??''),formula:!!value.formulaValue});
   minRow=Math.min(minRow,rowNumber);minColumn=Math.min(minColumn,column);maxRow=Math.max(maxRow,rowNumber);maxColumn=Math.max(maxColumn,column);
  }
  const range=source.selections?.find((s:any)=>s.sheetId===sheet.properties.sheetId)?.range??(maxRow?address(minRow,minColumn)+':'+address(maxRow,maxColumn):'A1:A1');
  const at=(location:string):Cell=>{
   const p=coordinates(location);
   const merge=sheet.merges?.find((m:any)=>p.row>m.startRowIndex&&p.row<=m.endRowIndex&&p.column>m.startColumnIndex&&p.column<=m.endColumnIndex);
   const master=merge?address(merge.startRowIndex+1,merge.startColumnIndex+1):location;
   return entries.get(master)??{address:master,text:'',formula:false};
  };
  return {name:sheet.properties.title,cells:[...entries.values()].filter(c=>at(c.address).address===c.address),at,contains:(location:string)=>inside(location,range)};
 });
 return targets(sheets,questions);
}
