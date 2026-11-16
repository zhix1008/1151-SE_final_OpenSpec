import {it,expect} from 'vitest';
import {renumberQuestions} from '../../apps/web/src/preparation-input.js';
it('題組變更與刪除後重新連號，保留題目身分與回填位置',()=>{
 const questions=['A','A','B','B'].map((groupKey,i)=>({id:String(i),groupKey,label:String(10+i),locator:{kind:'text',start:i*4,end:i*4+3}}));
 expect(renumberQuestions(questions).map(q=>q.label)).toEqual(['1','2','1','2']);
 const remaining=renumberQuestions(questions.filter(q=>q.id!=='0'&&q.id!=='2'));
 expect(remaining.map(q=>q.label)).toEqual(['1','1']);
 expect(remaining.map(q=>q.id)).toEqual(['1','3']);expect(remaining[0].locator).toEqual(questions[1].locator);
 expect(renumberQuestions(questions.map(q=>({...q,groupKey:'A'}))).map(q=>q.label)).toEqual(['1','2','3','4']);
});
