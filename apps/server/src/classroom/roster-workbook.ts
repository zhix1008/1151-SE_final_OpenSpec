import ExcelJS from 'exceljs';
import {ensure} from '../errors.js';
import {openWorkbook} from '../imports/parse.js';
export type RosterGroup={name:string;students:string[]};
export async function rosterTemplate(){
 const book=new ExcelJS.Workbook(),sheet=book.addWorksheet('分組名單');
 sheet.columns=[{header:'組別名稱',key:'team',width:24},{header:'學生姓名',key:'student',width:28}];
 sheet.addRows([{team:'第一組',student:'王小明'},{team:'第一組',student:'李小華'},{team:'第二組',student:'陳小美'},{team:'第三組',student:''}]);
 sheet.views=[{state:'frozen',ySplit:1}];sheet.autoFilter='A1:B5';
 sheet.getRow(1).font={bold:true,color:{argb:'FFFFFFFF'}};sheet.getRow(1).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF087B6D'}};
 const help=book.addWorksheet('填寫說明');help.getColumn(1).width=100;
 for(const text of ['Excel 分組匯入範本','請將「分組名單」工作表的範例替換成自己的名單，保留第一列表頭。','一位學生一列，同組填相同組別名稱；學生姓名留空可只建立組別。','組別名稱與姓名最多 80 字；最多 100 組、1000 筆資料，限 .xlsx、2 MiB。','同名組別合併，同組同名學生略過，不會刪除既有組別、移動學生或覆蓋既有資料。','同組有同名學生時，請在姓名加上座號，例如「01 王小明」、「02 王小明」。','學生以組別加入碼及名單上的完整姓名加入，會沿用名單紀錄。','先上傳預覽，再按確認匯入；範例資料也會匯入，請先替換。'])help.addRow([text]);
 help.getCell('A1').font={bold:true,size:16};help.eachRow(row=>{row.alignment={wrapText:true,vertical:'top'};row.height=32;});
 return Buffer.from(await book.xlsx.writeBuffer());
}
export async function parseRoster(buffer:Buffer){
 const book=await openWorkbook(buffer),sheet=book.getWorksheet('分組名單')??book.worksheets[0];
 ensure(sheet,'INVALID_ROSTER','Excel 沒有可讀取的工作表',400);
 ensure(sheet.rowCount<=1001&&sheet.columnCount<=20,'INVALID_ROSTER','分組名單最多 1000 筆資料及 20 欄',400);
 const text=(row:number,column:number)=>{
  const cell=sheet.getCell(row,column);
  ensure(cell.type!==ExcelJS.ValueType.Formula,'INVALID_ROSTER',`第 ${row} 列不可使用公式，請貼上文字值`,400);
  return cell.text.trim();
 };
 const headers=Array.from({length:sheet.columnCount},(_,i)=>text(1,i+1));
 ensure(headers.filter(h=>h==='組別名稱').length===1&&headers.filter(h=>h==='學生姓名').length===1,'INVALID_ROSTER','第一列必須包含「組別名稱」與「學生姓名」，可先下載 Excel 範本',400);
 const teamColumn=headers.indexOf('組別名稱')+1,studentColumn=headers.indexOf('學生姓名')+1;
 const groups=new Map<string,Set<string>>();let duplicateRows=0;
 for(let row=2;row<=sheet.rowCount;row++){
  const name=text(row,teamColumn),student=text(row,studentColumn);
  if(!name&&!student)continue;
  ensure(name,'INVALID_ROSTER',`第 ${row} 列缺少組別名稱`,400);
  ensure(name.length<=80&&student.length<=80,'INVALID_ROSTER',`第 ${row} 列的組別名稱或姓名超過 80 字`,400);
  const names=groups.get(name)??new Set<string>();
  if(student){if(names.has(student))duplicateRows++;else names.add(student);}
  groups.set(name,names);
 }
 ensure(groups.size>0&&groups.size<=100,'INVALID_ROSTER','請提供 1～100 個組別',400);
 return {groups:[...groups].map(([name,students])=>({name,students:[...students]})),duplicateRows};
}
