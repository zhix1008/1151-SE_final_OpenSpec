import type { sheets_v4 as Sheets } from 'googleapis';
import { isDeepStrictEqual } from 'node:util';
import { ensure } from '../errors.js';
import { replaceRanges, sources, type FinalValue } from '../exports/render.js';
import { googlePromptTargets,coordinates } from '../imports/prompt-targets.js';

type Snapshot = Sheets.Schema$Spreadsheet;
type Cell = Sheets.Schema$CellData;
type Request = Sheets.Schema$Request;
const fields = 'userEnteredValue,userEnteredFormat,note,textFormatRuns';
function writable(cell: Cell): Cell {
 return Object.fromEntries(fields.split(',').filter(k => cell[k as keyof Cell] != null).map(k => [k,cell[k as keyof Cell]]));
}
function cellAt(sheet: Sheets.Schema$Sheet, row: number, column: number): Cell {
 for (const grid of sheet.data ?? []) {
  const cell = grid.rowData?.[row-(grid.startRow??0)]?.values?.[column-(grid.startColumn??0)];
  if (cell) return writable(cell);
 }
 return {};
}
export function sameSource(a: Snapshot,b: Snapshot) {
 const relevant = (snapshot: Snapshot) => snapshot.sheets?.map(s=>({
  id:s.properties?.sheetId, title:s.properties?.title, merges:s.merges??[],
  data:s.data?.map(g=>({row:g.startRow??0,col:g.startColumn??0,rows:g.rowData?.map(r=>r.values?.map(writable)??[])}))
 }));
 return isDeepStrictEqual(relevant(a),relevant(b));
}
export function requireUnchangedSource(imported:Snapshot,current:Snapshot){
 ensure(sameSource(imported,current),'GOOGLE_SOURCE_CHANGED','原稿已變更，請改用完成版副本');
}
export function answerCells(snapshot:Snapshot, answers:FinalValue[],source?:any) {
 const groups = new Map<string, FinalValue[]>();
 for(const answer of answers){
  const loc=answer.locator;
  ensure(loc.kind==='cell','INVALID_MAPPING','試算表需要儲存格定位');
  const key=JSON.stringify([loc.sheet,loc.address]);
  groups.set(key,[...(groups.get(key)??[]),answer]);
 }
 const targets=[...groups.values()].map(group=>{
  const loc=group[0].locator;
  ensure(loc.kind==='cell','INVALID_MAPPING','試算表需要儲存格定位');
  const sheet=snapshot.sheets?.find(s=>s.properties?.title===loc.sheet);
  const match=/^([A-Z]+)([1-9]\d*)$/.exec(loc.address);
  ensure(sheet && match,'INVALID_MAPPING','找不到原稿位置');
  const rowIndex=Number(match[2])-1,columnIndex=[...match[1]].reduce((v,c)=>v*26+c.charCodeAt(0)-64,0)-1;
  const start={sheetId:sheet.properties!.sheetId!,rowIndex,columnIndex};
  const old=cellAt(sheet,rowIndex,columnIndex);
  ensure(!old.userEnteredValue?.formulaValue,'INVALID_MAPPING','公式儲存格不可回填');
  const text=loc.start===undefined?group[0].answer.trim():replaceRanges(old.userEnteredValue?.stringValue??'',group,a=>a.answer.trim());
  const note=[old.note,...group.map(a=>sources[a.source]+'：'+a.answer.trim())].filter(Boolean).join('\n');
  const cell:Cell={userEnteredValue:{stringValue:text},note,userEnteredFormat:{...old.userEnteredFormat,backgroundColorStyle:{rgbColor:{red:1,green:0.9,blue:0.54}},textFormat:{...old.userEnteredFormat?.textFormat,bold:true}}};
  return {target:loc.sheet+'!'+loc.address,start,cell,kind:'answer' as 'answer'|'prompt'};
 });
 for(const prompt of googlePromptTargets(snapshot,answers,source)){
  const sheet=snapshot.sheets!.find(s=>s.properties?.title===prompt.sheet)!;
  const {row,column}=coordinates(prompt.address),start={sheetId:sheet.properties!.sheetId!,rowIndex:row-1,columnIndex:column-1};
  const old=cellAt(sheet,start.rowIndex,start.columnIndex);
  const cell:Cell={userEnteredValue:{stringValue:prompt.prompt},userEnteredFormat:{...old.userEnteredFormat,wrapStrategy:'WRAP'},...(old.note?{note:old.note}:{})};
  targets.push({target:prompt.sheet+'!'+prompt.address,start,cell,kind:'prompt'});
 }
 return targets;
}
export type TargetCells=ReturnType<typeof answerCells>;
export function answerRequests(targets:TargetCells):Request[] {
 return targets.map(t=>({updateCells:{start:t.start,rows:[{values:[t.cell]}],fields}}));
}
export function matchesWritten(snapshot:Snapshot,targets:TargetCells){
 return targets.every(t=>{
  const sheet=snapshot.sheets?.find(s=>s.properties?.sheetId===t.start.sheetId);
  if(!sheet)return false;
  const actual=cellAt(sheet,t.start.rowIndex,t.start.columnIndex);
  const actualText=actual.userEnteredValue?.stringValue??(Object.keys(actual.userEnteredValue??{}).length===0?'':null);
  if(t.kind==='prompt')return (actual.userEnteredValue?.stringValue??'')===t.cell.userEnteredValue?.stringValue && (actual.note??'')===(t.cell.note??'') && actual.userEnteredFormat?.wrapStrategy==='WRAP';
  const color=actual.userEnteredFormat?.backgroundColorStyle?.rgbColor;
  const expected=t.cell.userEnteredFormat?.backgroundColorStyle?.rgbColor;
  // Sheets stores RGB at byte precision and returns normalized floating-point channels.
  const highlighted=color&&expected&&(['red','green','blue'] as const).every(
   channel=>Math.abs((color[channel]??0)-(expected[channel]??0))<=1/255+1e-7
  );
  return actualText===(t.cell.userEnteredValue?.stringValue??'') && actual.note===t.cell.note && actual.userEnteredFormat?.textFormat?.bold===true && Boolean(highlighted);
 });
}
// Only a newly created, app-owned spreadsheet is initialized this way. Replace its default tab atomically.
export function copyRequests(snapshot:Snapshot, targets:TargetCells, blankId:number, jobId:string):Request[]{
 const requests:Request[]=[];
 requests.push({updateSheetProperties:{properties:{sheetId:blankId,title:'tmp-'+jobId},fields:'title'}});
 for (const [index,sheet] of (snapshot.sheets??[]).entries()){
  const sheetId=blankId+index+1;
  requests.push({addSheet:{properties:{sheetId,title:sheet.properties!.title,gridProperties:sheet.properties!.gridProperties}}});
  for(const grid of sheet.data??[]){
   if(grid.rowData?.length)requests.push({updateCells:{start:{sheetId,rowIndex:grid.startRow??0,columnIndex:grid.startColumn??0},rows:grid.rowData.map(r=>({values:r.values?.map(writable)??[]})),fields}});
  }
  for(const range of sheet.merges??[])requests.push({mergeCells:{range:{...range,sheetId},mergeType:'MERGE_ALL'}});
  requests.push(...answerRequests(targets.filter(t=>t.start.sheetId===sheet.properties!.sheetId).map(t=>({...t,start:{...t.start,sheetId}}))));
 }
 requests.push({deleteSheet:{sheetId:blankId}},{createDeveloperMetadata:{developerMetadata:{metadataKey:'guidedNotesExport',metadataValue:jobId,visibility:'DOCUMENT',location:{spreadsheet:true}}}});
 return requests;
}
