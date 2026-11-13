import { it,expect } from 'vitest';
import ExcelJS from 'exceljs';
import { csv,renderNotes,type FinalValue } from '../../apps/server/src/exports/render.js';
it('文字從後往前回填、Markdown 轉義與 TXT 來源，未定案保留',async()=>{
 const original=Buffer.from('甲 ___，乙 _____，丙 ___');
 const answers:FinalValue[]=[{question_id:'1',answer:'*特殊*',source:'student',locator:{kind:'text',start:2,end:5}},{question_id:'2',answer:'更長的答案',source:'teacher_correction',locator:{kind:'text',start:9,end:14}}];
 const md=await renderNotes({format:'md',original},answers,true);
 expect(md.output.toString()).toContain('**\\*特殊\\***〔學生答案〕');expect(md.output.toString()).toContain('**更長的答案**〔教師補正〕');expect(md.output.toString()).toContain('丙 ___');expect(md.output.toString()).toContain('部分結果');
 const txt=await renderNotes({format:'txt',original},answers,false);expect(txt.output.toString()).toContain('*特殊*〔學生答案〕');
});
it('XLSX 保留合併、標記及公式，回填字面文字、高亮與註記',async()=>{
 const w=new ExcelJS.Workbook(),s=w.addWorksheet('學習單');s.mergeCells('B5:B6');s.getCell('B5').value=1;s.getCell('G5').value='（1）';s.getCell('G6').value='（2）';s.getCell('H5').value='';s.getCell('A1').value={formula:'1+1',result:2};s.mergeCells('G11:H11');
 const original=Buffer.from(await w.xlsx.writeBuffer());
 const values:FinalValue[]=[{question_id:'1',answer:'=1+2',source:'student',locator:{kind:'cell',sheet:'學習單',address:'H5'}},{question_id:'2',answer:'老師答案',source:'teacher_no_winner',locator:{kind:'cell',sheet:'學習單',address:'G11'}}];
 const output=await renderNotes({format:'xlsx',original},values,true),read=new ExcelJS.Workbook();await read.xlsx.load(output.output as any);
 const sheet=read.getWorksheet('學習單')!;
 expect(sheet.getCell('H5').value).toBe('=1+2');expect(sheet.getCell('H5').type).toBe(ExcelJS.ValueType.String);expect(sheet.getCell('H5').font.bold).toBe(true);expect(sheet.getCell('B6').master.address).toBe('B5');expect(sheet.getCell('H11').master.address).toBe('G11');expect(sheet.getCell('G5').value).toBe('（1）');expect(sheet.getCell('A1').formula).toBe('1+1');expect(JSON.stringify(sheet.getCell('G11').note)).toContain('無組別答對');expect(read.worksheets).toHaveLength(2);
});
it('CSV 保留逗號引號換行 Unicode，公式及原單引號可逆保護',()=>{
 const text=csv(['Answer'],[{Answer:' =1+1'},{Answer:"'原文"},{Answer:'甲,"乙"\n丙'}]).toString();
 expect(text).toContain('"\' =1+1"');expect(text).toContain('"\'\'原文"');expect(text).toContain('"甲,""乙""\n丙"');
});
