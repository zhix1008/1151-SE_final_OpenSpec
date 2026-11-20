import {it,expect} from 'vitest';
import ExcelJS from 'exceljs';
import {parseRoster,rosterTemplate} from '../../apps/server/src/classroom/roster-workbook.js';
it('範本可直接解析，分組重複列去重，姓名留空可建立空組',async()=>{
 const parsed=await parseRoster(await rosterTemplate());
 expect(parsed.groups).toEqual([{name:'第一組',students:['王小明','李小華']},{name:'第二組',students:['陳小美']},{name:'第三組',students:[]}]);
 const book=new ExcelJS.Workbook(),sheet=book.addWorksheet('自訂名稱');
 sheet.addRows([['學生姓名','組別名稱'],[' 小明 ',' A '],['小明','A'],['','B'],['','']]);
 const actual=await parseRoster(Buffer.from(await book.xlsx.writeBuffer()));
 expect(actual).toEqual({groups:[{name:'A',students:['小明']},{name:'B',students:[]}],duplicateRows:1});
});
it('分組檔拒絕缺少表頭、無組名、公式及超過資料上限',async()=>{
 const book=new ExcelJS.Workbook(),sheet=book.addWorksheet('分組名單');
 const parse=async()=>parseRoster(Buffer.from(await book.xlsx.writeBuffer()));
 sheet.addRow(['組別','姓名']);await expect(parse()).rejects.toThrow('第一列');
 sheet.getRow(1).values=['組別名稱','學生姓名'];sheet.addRow(['','小明']);await expect(parse()).rejects.toThrow('第 2 列缺少組別名稱');
 sheet.getCell('A2').value='A';sheet.getCell('B2').value={formula:'1+1',result:2};await expect(parse()).rejects.toThrow('不可使用公式');
 sheet.getCell('B2').value='小明';sheet.getCell('A1002').value='B';await expect(parse()).rejects.toThrow('最多 1000');
});
