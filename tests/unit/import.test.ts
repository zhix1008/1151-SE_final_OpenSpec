import { it,expect } from 'vitest';
import ExcelJS from 'exceljs';
import { blanks,parseDocument,checkZip } from '../../apps/server/src/imports/parse.js';
import { renderNotes } from '../../apps/server/src/exports/render.js';
async function workbook(grouped:boolean){
 const w=new ExcelJS.Workbook(),s=w.addWorksheet('學習單');
 s.getCell('B4').value='題號';s.mergeCells('C4:F4');s.getCell('C4').value='題目';s.mergeCells('G4:H4');s.getCell('G4').value='作答';
 if(grouped){
  for(const [r,n] of [[5,1],[8,2]]){
   s.mergeCells('B'+r+':B'+(r+1));s.getCell('B'+r).value=n;
   for(let offset=0;offset<2;offset++){const row=r+offset;s.mergeCells('C'+row+':F'+row);s.getCell('C'+row).value='測試小題';s.getCell('G'+row).value='（'+(offset+1)+'）';s.getCell('H'+row).value='';}
  }
  for(const [r,n] of [[11,3],[13,4]]){s.getCell('B'+r).value=n;s.getCell('C'+r).value='單題';s.mergeCells('G'+r+':H'+r);}
 }else{
  for(let i=0;i<6;i++){const row=5+i*2;s.getCell('B'+row).value=i+1;s.mergeCells('C'+row+':F'+row);s.getCell('C'+row).value='單題';s.mergeCells('G'+row+':H'+row);}
 }return Buffer.from(await w.xlsx.writeBuffer());
}
it('TXT 同列底線與 Unicode 位置可回填',async()=>{
 const text='中文😀 ___，第二個 _____';const doc=await parseDocument('a.txt',Buffer.from(text));
 expect(doc.questions).toHaveLength(2);for(const q of doc.questions){if(q.locator.kind==='text')expect(text.slice(q.locator.start,q.locator.end)).toMatch(/^_+$/);}
});
it('Markdown 排除程式碼、分隔線與跳脫，保留正文',()=>{
 const text='答案 ___\n\n___\n\n'+String.fromCharCode(96)+'___'+String.fromCharCode(96)+'\n\n\\___\n\n    ___\n\n正文 _____';
 const found=blanks(text,true);expect(found.map(p=>text.slice(p.start,p.end))).toEqual(['___','_____']);
});
it('文字題文按行取得，長題保留開頭，同列填空各自標出位置',async()=>{
 const long='請根據以下段落回答。'.repeat(12)+'答案 ___。';
 const source=['第一題 ___。',long,'甲 ___，乙 ___。','什麼是資料庫？','___'].join('\r\n');
 for(const format of ['txt','md']){
  // Markdown treats an isolated run of underscores as a thematic break.
  const doc=await parseDocument('學習單.'+format,Buffer.from(source));
  expect(doc.questions.map(q=>q.prompt)).toEqual([
   '第一題 ___。',long,'甲 【___】，乙 ___。','甲 ___，乙 【___】。',...(format==='txt'?['什麼是資料庫？\n___']:[])
  ]);
 }
});
it('兩種表格版型的題組及映射正確',async()=>{
 const grouped=await parseDocument('g.xlsx',await workbook(true));
 expect(Object.values(Object.groupBy(grouped.questions,q=>q.groupKey)).map(q=>q!.length)).toEqual([2,2,1,1]);
 expect(grouped.questions.map(q=>(q.locator as any).address)).toEqual(['H5','H6','H8','H9','G11','G13']);
 const single=await parseDocument('s.xlsx',await workbook(false));
 expect(single.questions).toHaveLength(6);expect(new Set(single.questions.map(q=>q.groupKey)).size).toBe(6);
 for(const groupedLayout of [true,false]){
  const original=await workbook(groupedLayout);
  const doc=await parseDocument('test.xlsx',original);
  const answers=doc.questions.map((q,i)=>({question_id:q.id,answer:'=文字'+i,source:'student',locator:q.locator}));
  const completed=await renderNotes({format:'xlsx',original},answers,false);
  const read=new ExcelJS.Workbook();await read.xlsx.load(completed.output as any);
  const sheet=read.worksheets[0],positions=groupedLayout?['H5','H6','H8','H9','G11','G13']:['G5','G7','G9','G11','G13','G15'];
  positions.forEach((address,i)=>{const cell=sheet.getCell(address);expect(cell.value).toBe('=文字'+i);expect(cell.font.bold).toBe(true);expect(cell.note).toContain('學生答案');});
  if(groupedLayout){expect(sheet.getCell('G5').value).toBe('（1）');expect(sheet.getCell('B9').master.address).toBe('B8');}
  else expect(sheet.getCell('H15').master.address).toBe('G15');
 }
});
it('XLSX 最右欄為小題標記時可定位尚未建立的答案格，明確指定範圍仍有效',async()=>{
 const book=new ExcelJS.Workbook(),sheet=book.addWorksheet('題組');
 sheet.addRows([['題號','題目','作答'],[1,'元素符號','（1）'],[null,'元素名稱','（2）']]);
 sheet.mergeCells('A2:A3');
 const original=Buffer.from(await book.xlsx.writeBuffer());
 const doc=await parseDocument('題組.xlsx',original);
 expect(doc.questions.map(q=>q.locator)).toEqual([
  {kind:'cell',sheet:'題組',address:'D2'},{kind:'cell',sheet:'題組',address:'D3'}
 ]);
 expect(doc.questions[0].groupKey).toBe(doc.questions[1].groupKey);
 const answers=doc.questions.map((q,i)=>({question_id:q.id,source:'student',answer:['Fe','鐵'][i],locator:q.locator}));
 const completed=await renderNotes({format:'xlsx',original},answers,false);
 const result=new ExcelJS.Workbook();await result.xlsx.load(completed.output as any);
 expect(result.worksheets[0].getCell('C2').text).toBe('（1）');
 expect(result.worksheets[0].getCell('D3').text).toBe('鐵');
 const cropped=await parseDocument('題組.xlsx',original,['題組'],{'題組':'A1:C3'});
 expect(cropped.questions).toHaveLength(0);
});

it('同格多填空依工作表列欄排序，結構化答案去重',async()=>{
 const w=new ExcelJS.Workbook(),s=w.addWorksheet('內容');
 s.getCell('A1').value='硬體 ___，軟體 ___';s.getCell('B2').value='下一題 ___';
 const parsed=await parseDocument('a.xlsx',Buffer.from(await w.xlsx.writeBuffer()));
 expect(parsed.questions.map(q=>(q.locator as any).address)).toEqual(['A1','A1','B2']);
 const g=new ExcelJS.Workbook(),t=g.addWorksheet('題目');
 t.getCell('A1').value='題號';t.getCell('B1').value='題目';t.getCell('C1').value='作答';
 t.getCell('A2').value=1;t.getCell('B2').value='填入';t.getCell('C2').value='___';
 const dedup=await parseDocument('b.xlsx',Buffer.from(await g.xlsx.writeBuffer()));
 expect(dedup.questions).toHaveLength(1);
});
it('拒絕損毀、錯誤格式、非UTF8、過量小題及巨型壓縮內容',async()=>{
 await expect(parseDocument('a.xlsx',Buffer.from('broken'))).rejects.toMatchObject({code:'INVALID_FILE'});
 await expect(parseDocument('a.exe',Buffer.from('___'))).rejects.toMatchObject({code:'UNSUPPORTED_FORMAT'});
 await expect(parseDocument('a.txt',Buffer.from([0xff]))).rejects.toMatchObject({code:'INVALID_ENCODING'});
 await expect(parseDocument('a.txt',Buffer.from('___ '.repeat(201)))).rejects.toMatchObject({code:'TOO_MANY_QUESTIONS'});
 await expect(parseDocument('a.txt',Buffer.alloc(10*1024*1024+1))).rejects.toMatchObject({code:'TOO_LARGE'});
 await expect(checkZip(await workbook(false),100)).rejects.toMatchObject({code:'TOO_LARGE'});
});
