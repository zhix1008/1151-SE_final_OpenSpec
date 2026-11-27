import {expect,it} from 'vitest';
import {answerCells,matchesWritten,answerRequests,copyRequests} from '../../apps/server/src/google/output.js';

it('Google 題目與作答分欄回填，副本、覆寫及寫後核對都包含題目',()=>{
 const value=(text:string)=>({userEnteredValue:{stringValue:text}});
 const snapshot={sheets:[{properties:{sheetId:0,title:'學習單'},data:[{rowData:[{values:[value('題號'),value('題目'),value('作答')]},{values:[value('1'),{...value('原題目'),note:'保留註記'},value('___')]}]}]}]};
 const answers=[{question_id:'1',prompt:'=更新題目',answer:'答案',source:'student',locator:{kind:'cell' as const,sheet:'學習單',address:'C2'}}];
 const targets=answerCells(snapshot,answers);
 expect(targets.map(t=>t.target)).toEqual(['學習單!C2','學習單!B2']);
 const requests=answerRequests(targets);expect(requests[1].updateCells?.rows?.[0].values?.[0].userEnteredValue).toEqual({stringValue:'=更新題目'});
 expect(JSON.stringify(copyRequests(snapshot,targets,10,'job'))).toContain('=更新題目');
 const written:any=structuredClone(snapshot);
 for(const t of targets)written.sheets[0].data[0].rowData[t.start.rowIndex].values[t.start.columnIndex]=structuredClone(t.cell);
 expect(matchesWritten(written,targets)).toBe(true);
 expect(written.sheets[0].data[0].rowData[1].values[1].note).toBe('保留註記');
 written.sheets[0].data[0].rowData[1].values[1].userEnteredValue.stringValue='錯誤題目';
 expect(matchesWritten(written,targets)).toBe(false);
 expect(()=>answerCells(snapshot,[{...answers[0],locator:{...answers[0].locator,promptAddress:'C2'}}])).toThrow('不可重疊');
 expect(()=>answerCells(snapshot,[{...answers[0],locator:{...answers[0].locator,promptAddress:'B3'}}])).toThrow('超出匯入範圍');
});

it('表格外側的獨立填空只回填自身，不改寫同列的題目',()=>{
 const value=(text:string)=>({userEnteredValue:{stringValue:text}});
 const snapshot={sheets:[{properties:{sheetId:0,title:'學習單'},data:[{rowData:[
  {values:['題號','題目','作答','備註'].map(value)},
  {values:['1','正式題目','（1）','','另外填 ___'].map(value)},
 ]}]}]};
 const targets=answerCells(snapshot,[{question_id:'1',prompt:'另外填 ___',answer:'乙',source:'student',locator:{kind:'cell',sheet:'學習單',address:'E2',start:4,end:7}}]);
 expect(targets.map(t=>t.target)).toEqual(['學習單!E2']);
 expect(targets[0].cell.userEnteredValue?.stringValue).toBe('另外填 乙');
});

it('寫後驗證接受 Google 色階取整，但拒絕錯色及缺少註記',()=>{
 const properties={sheetId:0,title:'學習單'};
 const targets=answerCells({sheets:[{properties}]},[{question_id:'1',answer:'驗收',source:'teacher_no_winner',locator:{kind:'cell',sheet:'學習單',address:'A1'}}]);
 const cell=structuredClone(targets[0].cell);
 const snapshot={sheets:[{properties,data:[{rowData:[{values:[cell]}]}]}]};
 const rgb=cell.userEnteredFormat!.backgroundColorStyle!.rgbColor!;
 Object.assign(rgb,{red:1,green:0.8980392,blue:0.5372549});
 expect(matchesWritten(snapshot,targets)).toBe(true);
 rgb.blue=0.8;
 expect(matchesWritten(snapshot,targets)).toBe(false);
 rgb.blue=0.5372549;
 delete cell.note;
 expect(matchesWritten(snapshot,targets)).toBe(false);
});
it('Google 留白寫入包含註記，寫後核對接受省略的空儲存格值',()=>{
 const properties={sheetId:0,title:'學習單'};
 const targets=answerCells({sheets:[{properties}]},[{question_id:'1',answer:'',source:'unanswered',locator:{kind:'cell',sheet:'學習單',address:'A1'}}]);
 expect(targets[0].cell.userEnteredValue).toEqual({stringValue:''});expect(targets[0].cell.note).toContain('未補答');
 const cell=structuredClone(targets[0].cell);delete cell.userEnteredValue;
 expect(matchesWritten({sheets:[{properties,data:[{rowData:[{values:[cell]}]}]}]},targets)).toBe(true);
 cell.userEnteredValue={numberValue:0};
 expect(matchesWritten({sheets:[{properties,data:[{rowData:[{values:[cell]}]}]}]},targets)).toBe(false);
});
