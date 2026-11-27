import ExcelJS from 'exceljs';
import type { Locator } from '../imports/parse.js';
import {xlsxPromptTargets} from '../imports/prompt-targets.js';
export interface FinalValue {question_id:string;answer:string;source:string;locator:Locator;prompt?:string;}
export const sources:Record<string,string>={student:'學生答案',teacher_correction:'教師補正',teacher_no_winner:'教師提供答案（無組別答對）',unanswered:'未補答（無組別答對）'};
export function csv(headers:string[],rows:Record<string,unknown>[]){
 const cell=(value:unknown)=>{let text=value==null?'':String(value);if(/^'|^[\s]*[=+\-@]|^[\t\r\n]/u.test(text))text="'"+text;return '"'+text.replaceAll('"','""')+'"';};
 return Buffer.from('\uFEFF'+[headers.map(cell).join(','),...rows.map(row=>headers.map(k=>cell(row[k])).join(','))].join('\r\n')+'\r\n','utf8');
}
export function replaceRanges(text:string,answers:FinalValue[],format:(a:FinalValue)=>string){
 let result=text;
 for(const a of [...answers].sort((a,b)=>(b.locator as any).start-(a.locator as any).start)){
  const locator=a.locator as {start:number;end:number};result=result.slice(0,locator.start)+format(a)+result.slice(locator.end);
 }return result;
}
function markdown(value:string){return value.split('\n').map(line=>'**'+line.replace(/[\\`*_[\]{}()<>&#+.!|~-]/g,'\\$&')+'**').join('  \n');}
export async function renderNotes(doc:{format:string;original:Buffer;source?:any},answers:FinalValue[],partial:boolean){
 if(doc.format==='txt'||doc.format==='md'){
  const text=new TextDecoder('utf-8').decode(doc.original);
  return {output:Buffer.from((partial?'〔部分結果：尚未定案的填空保留原狀〕\n\n':'')+replaceRanges(text,answers,a=>(a.source==='unanswered'?'___':doc.format==='md'?markdown(a.answer.trim()):a.answer.trim())+'〔'+sources[a.source]+'〕')),extension:doc.format,contentType:'text/plain; charset=utf-8'};
 }
 const workbook=new ExcelJS.Workbook();await workbook.xlsx.load(doc.original as any);
 const prompts=xlsxPromptTargets(workbook,answers,doc.source);
 const cells=Object.groupBy(answers,a=>{const loc=a.locator as Extract<Locator,{kind:'cell'}>;return loc.sheet+'!'+loc.address;});
 for(const group of Object.values(cells)){
  const values=group!,loc=values[0].locator as Extract<Locator,{kind:'cell'}>,cell=workbook.getWorksheet(loc.sheet)!.getCell(loc.address);
  cell.value=loc.start===undefined?values[0].answer.trim():replaceRanges(cell.value==null?'':cell.text,values,a=>a.answer.trim());
  cell.font={...cell.font,bold:true};cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFFFE68A'}};
  const existing=cell.note;
  const annotation=values.map(a=>sources[a.source]+'：'+a.answer.trim()).join('\n');
  if(existing && typeof existing==='object'){
   const texts=existing.texts??[];
   cell.note={...existing,texts:[...texts,{text:(texts.length?'\n':'')+annotation}]};
  }else cell.note=existing?existing+'\n'+annotation:annotation;
 }
 for(const prompt of prompts){
  const cell=workbook.getWorksheet(prompt.sheet)!.getCell(prompt.address);
  cell.value=prompt.prompt;cell.alignment={...cell.alignment,wrapText:true};
 }
 if(partial){let name='部分結果';while(workbook.getWorksheet(name))name+='註';workbook.addWorksheet(name).getCell('A1').value='部分結果：未定案填空保留原狀。';}
 return {output:Buffer.from(await workbook.xlsx.writeBuffer()),extension:'xlsx',contentType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'};
}
