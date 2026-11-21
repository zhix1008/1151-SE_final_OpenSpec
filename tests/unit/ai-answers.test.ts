import {randomUUID} from 'node:crypto';
import {it,expect,vi,afterEach} from 'vitest';
import {generateAnswers,aiSettings} from '../../apps/server/src/ai/answers.js';
import {aiBatches,applySuggestions} from '../../apps/web/src/ai-answer-draft.js';
const q={id:randomUUID(),prompt:'水的化學式是【___】。',groupKey:'1',label:'1',primary:'',accepted:''};
const suggestion={questionId:q.id,primaryAnswer:' H2O ',accepted:['H₂O','H₂O','H2O'],note:'核對化學式'};
function response(suggestions:unknown[]=[suggestion]){return new Response(JSON.stringify({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({suggestions})}]}]}));}
afterEach(()=>{vi.unstubAllEnvs();vi.restoreAllMocks();});
it('OpenAI 僅送題目、使用結構化回覆且不保存；回傳修剪去重後建議',async()=>{
 vi.stubEnv('OPENAI_API_KEY','test-key');vi.stubEnv('OPENAI_MODEL','test-model');
 const fetcher=vi.fn<typeof fetch>(async()=>response());
 const result=await generateAnswers([q],'國中自然',fetcher);
 expect(result).toEqual({model:'test-model',suggestions:[{...suggestion,primaryAnswer:'H2O',accepted:['H₂O']}]});
 const [url,options]=fetcher.mock.calls[0],body=JSON.parse(options!.body as string);
 expect(url).toBe('https://api.openai.com/v1/responses');expect(body.store).toBe(false);expect(body.tools).toBeUndefined();
 expect(body.text.format.strict).toBe(true);expect(body.model).toBe('test-model');expect(JSON.stringify(body)).not.toContain('test-key');
});
it('未設定金鑰不呼叫外部服務；未完成、拒絕、異常格式及題號錯配都拒收',async()=>{
 vi.stubEnv('OPENAI_API_KEY','');const fetcher=vi.fn<typeof fetch>();
 expect(aiSettings().configured).toBe(false);await expect(generateAnswers([q],'',fetcher)).rejects.toMatchObject({code:'AI_NOT_CONFIGURED'});expect(fetcher).not.toHaveBeenCalled();
 vi.stubEnv('OPENAI_API_KEY','test-key');
 for(const suggestions of [[],[suggestion,suggestion],[{...suggestion,questionId:randomUUID()}],[{...suggestion,primaryAnswer:''}]]){
  await expect(generateAnswers([q],'',async()=>response(suggestions))).rejects.toMatchObject({code:'AI_INVALID_RESPONSE'});
 }
 await expect(generateAnswers([q],'',async()=>new Response(JSON.stringify({status:'incomplete'})))).rejects.toMatchObject({code:'AI_INCOMPLETE'});
 await expect(generateAnswers([q],'',async()=>new Response(JSON.stringify({status:'completed',output:[{type:'message',content:[{type:'refusal'}]}]})))).rejects.toMatchObject({code:'AI_REFUSED'});
 await expect(generateAnswers([q],'',async()=>new Response('',{status:429}))).rejects.toMatchObject({code:'AI_RATE_LIMIT'});
 for(const error of [{code:'credit_balance_exhausted',type:'insufficient_quota'},{code:'insufficient_quota'},{type:'insufficient_quota'}]){
  await expect(generateAnswers([q],'',async()=>new Response(JSON.stringify({error}),{status:429}))).rejects.toMatchObject({code:'AI_QUOTA_EXHAUSTED'});
 }
 await expect(generateAnswers([q],'',async()=>new Response(JSON.stringify({error:{code:'rate_limit_exceeded'}}),{status:429}))).rejects.toMatchObject({code:'AI_RATE_LIMIT'});
 await expect(generateAnswers([q],'',async()=>new Response('secret-error',{status:401}))).rejects.toMatchObject({code:'AI_AUTH_FAILED'});
 await expect(generateAnswers([q],'',async()=>{throw Error('network-secret');})).rejects.toMatchObject({code:'AI_UNAVAILABLE'});
 const uncertain=await generateAnswers([q],'',async()=>response([{...suggestion,primaryAnswer:null}]));expect(uncertain.suggestions[0].accepted).toEqual([]);
});
it('草稿分批限制題數與字數，保留已有答案、編輯過與刪除的題目',()=>{
 const questions=Array.from({length:45},()=>({...q,id:randomUUID(),prompt:'字'.repeat(2000)}));
 const batches=aiBatches([...questions,{...q,primary:'老師答案'},{...q,accepted:'原寫法'},{...q,prompt:''}],'背景');
 expect(batches.flat()).toHaveLength(45);expect(batches.every(b=>b.length<=20&&b.reduce((n,x)=>n+x.prompt.length,2)<=30000)).toBe(true);
 const preview=[{...suggestion,primaryAnswer:'H2O',original:q}];
 expect(applySuggestions([q],preview)).toMatchObject({count:1,questions:[{primary:'H2O'}]});
 for(const patch of [{primary:'老師答案'},{prompt:'不同題目'},{accepted:'已有寫法'},{groupKey:'2'},{caseSensitive:true}])expect(applySuggestions([{...q,...patch}],preview).count).toBe(0);
 expect(applySuggestions([],preview).questions).toEqual([]);expect(applySuggestions([q],[{...preview[0],primaryAnswer:null}]).count).toBe(0);
});
