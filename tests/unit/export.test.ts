import { it,expect } from 'vitest';
import ExcelJS from 'exceljs';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { csv,renderNotes,type FinalValue } from '../../apps/server/src/exports/render.js';
it('XLSX 將修改題目及手動新增題目寫入題目欄，答案維持作答欄',async()=>{
 const w=new ExcelJS.Workbook(),s=w.addWorksheet('學習單');
 s.getCell('B4').value='題號';s.mergeCells('C4:F4');s.getCell('C4').value='題目';s.mergeCells('G4:H4');s.getCell('G4').value='作答';
 s.mergeCells('C5:F5');s.getCell('C5').value='原題目';s.getCell('G5').value='（1）';
 s.getCell('C9').value='未定案題目';s.getCell('H9').value='___';s.getCell('A1').value={formula:'1+1',result:2};
 const original=Buffer.from(await w.xlsx.writeBuffer());
 const values:FinalValue[]=[
  {question_id:'1',prompt:'更新後題目\n第二行',answer:'學生答案',source:'student',locator:{kind:'cell',sheet:'學習單',address:'H5'}},
  {question_id:'2',prompt:'=手動新增的題目',answer:'老師補答',source:'teacher_no_winner',locator:{kind:'cell',sheet:'學習單',address:'H7',promptAddress:'C7'}}
 ];
 const output=await renderNotes({format:'xlsx',original},values,true),read=new ExcelJS.Workbook();await read.xlsx.load(output.output as any);
 const sheet=read.getWorksheet('學習單')!;
 expect(sheet.getCell('C5').value).toBe('更新後題目\n第二行');expect(sheet.getCell('F5').master.address).toBe('C5');
 expect(sheet.getCell('C7').value).toBe('=手動新增的題目');expect(sheet.getCell('C7').type).toBe(ExcelJS.ValueType.String);
 expect(sheet.getCell('H5').value).toBe('學生答案');expect(sheet.getCell('H7').value).toBe('老師補答');expect(sheet.getCell('H7').font.bold).toBe(true);
 expect(sheet.getCell('G5').value).toBe('（1）');expect(sheet.getCell('C9').value).toBe('未定案題目');expect(sheet.getCell('H9').value).toBe('___');expect(sheet.getCell('A1').formula).toBe('1+1');
 for(const promptAddress of ['H5','A1','D5'])await expect(renderNotes({format:'xlsx',original},[{...values[0],locator:{...values[0].locator as Extract<FinalValue['locator'],{kind:'cell'}>,promptAddress}}],false)).rejects.toThrow();
});
it('文字從後往前回填、Markdown 轉義與 TXT 來源，未定案保留',async()=>{
 const original=Buffer.from('甲 ___，乙 _____，丙 ___');
 const answers:FinalValue[]=[{question_id:'1',answer:'*特殊*',source:'student',locator:{kind:'text',start:2,end:5}},{question_id:'2',answer:'更長的答案',source:'teacher_correction',locator:{kind:'text',start:9,end:14}}];
 const md=await renderNotes({format:'md',original},answers,true);
 expect(md.output.toString()).toContain('**\\*特殊\\***〔學生答案〕');expect(md.output.toString()).toContain('**更長的答案**〔教師補正〕');expect(md.output.toString()).toContain('丙 ___');expect(md.output.toString()).toContain('部分結果');
 const txt=await renderNotes({format:'txt',original},answers,false);expect(txt.output.toString()).toContain('*特殊*〔學生答案〕');
});
it('Markdown 閱讀器顯示含字元實體的答案原文',async()=>{
 const answer='&copy; &#65;';
 const result=await renderNotes({format:'md',original:Buffer.from('答案 ___')},
  [{question_id:'1',answer,source:'student',locator:{kind:'text',start:3,end:6}}],false);
 const [paragraph]=fromMarkdown(result.output.toString()).children;
 expect(paragraph).toMatchObject({type:'paragraph',children:[
  {type:'text',value:'答案 '},{type:'strong',children:[{type:'text',value:answer}]},{type:'text',value:'〔學生答案〕'}
 ]});
});

it('XLSX 保留合併、標記及公式，回填字面文字、高亮與註記',async()=>{
 const w=new ExcelJS.Workbook(),s=w.addWorksheet('學習單');s.mergeCells('B5:B6');s.getCell('B5').value=1;s.getCell('G5').value='（1）';s.getCell('G6').value='（2）';s.getCell('H5').value='';s.getCell('A1').value={formula:'1+1',result:2};s.mergeCells('G11:H11');
 const original=Buffer.from(await w.xlsx.writeBuffer());
 const values:FinalValue[]=[{question_id:'1',answer:'=1+2',source:'student',locator:{kind:'cell',sheet:'學習單',address:'H5'}},{question_id:'2',answer:'老師答案',source:'teacher_no_winner',locator:{kind:'cell',sheet:'學習單',address:'G11'}}];
 const output=await renderNotes({format:'xlsx',original},values,true),read=new ExcelJS.Workbook();await read.xlsx.load(output.output as any);
 const sheet=read.getWorksheet('學習單')!;
 expect(sheet.getCell('H5').value).toBe('=1+2');expect(sheet.getCell('H5').type).toBe(ExcelJS.ValueType.String);expect(sheet.getCell('H5').font.bold).toBe(true);expect(sheet.getCell('B6').master.address).toBe('B5');expect(sheet.getCell('H11').master.address).toBe('G11');expect(sheet.getCell('G5').value).toBe('（1）');expect(sheet.getCell('A1').formula).toBe('1+1');expect(JSON.stringify(sheet.getCell('G11').note)).toContain('無組別答對');expect(read.worksheets).toHaveLength(2);
});
it('XLSX 回填保留原有的多段格式註記，並附加答案來源',async()=>{
 const book=new ExcelJS.Workbook(),sheet=book.addWorksheet('學習單');
 sheet.getCell('A1').value='___';
 sheet.getCell('A1').note={texts:[{text:'原有',font:{bold:true}},{text:'教學提示'}]};
 const result=await renderNotes({format:'xlsx',original:Buffer.from(await book.xlsx.writeBuffer())},
  [{question_id:'1',answer:'甲',source:'student',locator:{kind:'cell',sheet:'學習單',address:'A1'}}],false);
 const read=new ExcelJS.Workbook();await read.xlsx.load(result.output as any);
 const note=read.worksheets[0].getCell('A1').note as ExcelJS.Comment;
 expect(note.texts?.map(t=>t.text).join('')).toBe('原有教學提示\n學生答案：甲');
 expect(note.texts?.[0].font?.bold).toBe(true);
});

it('CSV 保留逗號引號換行 Unicode，公式及原單引號可逆保護',()=>{
 const text=csv(['Answer'],[{Answer:' =1+1'},{Answer:"'原文"},{Answer:'甲,"乙"\n丙'}]).toString();
 expect(text).toContain('"\' =1+1"');expect(text).toContain('"\'\'原文"');expect(text).toContain('"甲,""乙""\n丙"');
});
it('留白定案匯出保留空答案與未補答註記，不產生空白 Markdown 粗體',async()=>{
 const original=Buffer.from('甲 ___');
 const answer:FinalValue={question_id:'1',answer:'',source:'unanswered',locator:{kind:'text',start:2,end:5}};
 for(const format of ['md','txt']){
  const result=await renderNotes({format,original},[answer],false);
  expect(result.output.toString()).toBe('甲 ___〔未補答（無組別答對）〕');
 }
 const book=new ExcelJS.Workbook(),sheet=book.addWorksheet('學習單');sheet.getCell('A1').value='___';
 const result=await renderNotes({format:'xlsx',original:Buffer.from(await book.xlsx.writeBuffer())},[{...answer,locator:{kind:'cell',sheet:'學習單',address:'A1'}}],false);
 const read=new ExcelJS.Workbook();await read.xlsx.load(result.output as any);
 expect(read.worksheets[0].getCell('A1').text).toBe('');expect(JSON.stringify(read.worksheets[0].getCell('A1').note)).toContain('未補答');
});
