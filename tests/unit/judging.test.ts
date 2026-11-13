import { it,expect } from 'vitest';
import { matches,verdict,validAnswer,candidate } from '../../apps/server/src/classroom/judging.js';
it('完全匹配只 trim 與 ASCII 大小寫，無答案待核對',()=>{
 const key={primary_answer:'CPU',accepted:['中央處理器'],case_sensitive:false};
 expect(matches('\u3000cpu\u00a0',key)).toBe(true);expect(matches('中央處理器',key)).toBe(true);
 for(const text of ['ＣＰＵ','C PU','CPU.'])expect(matches(text,key)).toBe(false);
 expect(matches('cpu',{...key,case_sensitive:true})).toBe(false);
 expect(matches('é',{...key,primary_answer:'É'})).toBe(false);
 expect(verdict('anything')).toBe('PENDING');
 expect(validAnswer('   ')).toBe(false);expect(validAnswer('...')).toBe(false);expect(validAnswer('💡')).toBe(false);
 expect(validAnswer('+',{...key,primary_answer:'+'})).toBe(true);expect(validAnswer('錯誤答案',key)).toBe(true);
});
it('各題組獨立取最高正確數及最早順位，零分無人得標、待核對阻擋',()=>{
 const s=(id:string,rank:number,answers:string[],disqualified=false)=>({id,rank,disqualified,answers:answers.map(final_verdict=>({final_verdict}))});
 const one=s('A',1,['CORRECT','INCORRECT','INCORRECT']);
 expect(candidate([one,s('B',2,['CORRECT','INCORRECT','INCORRECT'])]).winner?.id).toBe('A');
 expect(candidate([one,s('B',2,['CORRECT','CORRECT','CORRECT'])]).threshold).toBe(3);
 expect(candidate([s('A',1,['INCORRECT','CORRECT'])]).threshold).toBe(1);
 expect(candidate([s('A',1,['CORRECT'])]).threshold).toBe(1);
 expect(candidate([s('A',1,['INCORRECT'])]).winner).toBeNull();expect(candidate([]).winner).toBeNull();
 expect(candidate([one,s('B',2,['CORRECT','CORRECT','PENDING'])]).pending).toBe(true);
 expect(candidate([s('A',1,['PENDING'],true)]).pending).toBe(false);
});
