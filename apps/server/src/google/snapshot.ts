import { ensure } from '../errors.js';
import { limits,parseTables,type TableCell,type TableSheet } from '../imports/parse.js';
import type { sheets_v4 } from 'googleapis';

export function address(row:number,col:number){let letters='';for(let n=col;n>0;n=Math.floor((n-1)/26))letters=String.fromCharCode(65+(n-1)%26)+letters;return letters+row;}
export function usedRange(sheet:sheets_v4.Schema$Sheet){
 let firstRow=Infinity,firstColumn=Infinity,lastRow=0,lastColumn=0;
 for(const grid of sheet.data??[]){
  for(const [r,row] of (grid.rowData??[]).entries()){
   for(const [c,cell] of (row.values??[]).entries()){
    if(!cell.userEnteredValue)continue;
    const rowNumber=(grid.startRow??0)+r+1,column=(grid.startColumn??0)+c+1;
    firstRow=Math.min(firstRow,rowNumber);firstColumn=Math.min(firstColumn,column);
    lastRow=Math.max(lastRow,rowNumber);lastColumn=Math.max(lastColumn,column);
    // Sheets can omit an empty answer cell to the right of a subquestion number.
    if(/^[（(]\d+[）)]$/.test(cell.userEnteredValue.stringValue?.trim()??'')&&column<(sheet.properties?.gridProperties?.columnCount??Infinity)){
     lastColumn=Math.max(lastColumn,column+1);
    }
   }
  }
 }
 return lastRow ? address(firstRow,firstColumn)+':'+address(lastRow,lastColumn) : 'A1:A1';
}
export function parseGoogleSnapshot(snapshot:any,selections:{sheetId:number;range:string}[]) {
 const sheets:TableSheet[]=[];
 for(const {sheetId,range} of selections){
  const sheet=snapshot.sheets?.find((s:any)=>s.properties.sheetId===sheetId);
  ensure(sheet,'INVALID_SHEET','工作表不存在',400);
  const entries=new Map<string,TableCell>();
  const bounds=/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(range)!;
  const column=(s:string)=>[...s].reduce((v,c)=>v*26+c.charCodeAt(0)-64,0);
  const r1=Number(bounds[2]),r2=Number(bounds[4]),c1=column(bounds[1]),c2=column(bounds[3]);
  ensure(Number.isSafeInteger(r2)&&r1<=r2&&c1<=c2&&(r2-r1+1)*(c2-c1+1)<=limits.cells,'INVALID_RANGE','範圍無效或超過 100000 格，請指定較小的範圍',400);
  for(let row=r1;row<=r2;row++)for(let col=c1;col<=c2;col++)entries.set(address(row,col),{row,col,address:address(row,col),master:address(row,col),text:'',formula:false});
  for(const grid of sheet.data??[])for(let r=0;r<(grid.rowData?.length??0);r++){
   const values=grid.rowData[r].values??[];
   for(let c=0;c<values.length;c++){
    const row=(grid.startRow??0)+r+1,col=(grid.startColumn??0)+c+1;
    if(row<r1||row>r2||col<c1||col>c2)continue;
    const value=values[c].userEnteredValue??{};
    const text=value.stringValue??String(value.numberValue??value.boolValue??'');
    entries.set(address(row,col),{row,col,address:address(row,col),master:address(row,col),text,formula:!!value.formulaValue});
   }
  }
  for(const merge of sheet.merges??[]){
   const master=entries.get(address(merge.startRowIndex+1,merge.startColumnIndex+1));
   if(!master)continue;
   for(const cell of entries.values())if(cell.row>merge.startRowIndex&&cell.row<=merge.endRowIndex&&cell.col>merge.startColumnIndex&&cell.col<=merge.endColumnIndex){cell.master=master.address;cell.text=master.text;cell.formula=master.formula;}
  }
  ensure(entries.size<=limits.cells,'TOO_LARGE','工作表範圍超過限制',413);
  sheets.push({name:sheet.properties.title,cells:[...entries.values()]});
 }
 const questions=parseTables(sheets);
 ensure(questions.length<=limits.questions,'INVALID_QUESTIONS','每活動最多 200 個小題',400);
 return {questions,sheets:sheets.map(s=>s.name),warnings:['請確認所有定位；公式作答格未自動選取。',...(questions.length?[]:['請手動新增回填位置後確認。'])],format:'google' as const};
}
