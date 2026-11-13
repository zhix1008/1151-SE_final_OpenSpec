import {expect,it} from 'vitest';
import {answerCells,matchesWritten} from '../../apps/server/src/google/output.js';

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
