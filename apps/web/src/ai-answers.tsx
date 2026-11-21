import {useEffect,useRef,useState} from 'react';
import {api} from './api';
import type {Actions} from './main';
import {aiBatches,type DraftQuestion,type AnswerPreview} from './ai-answer-draft';

export function AIAnswers({base,documentId,questions,busy,run,onApply}:Actions&{base:string;documentId:string;questions:DraftQuestion[];onApply:(preview:AnswerPreview[])=>number}){
 const [settings,setSettings]=useState<{configured:boolean;model:string}|null>(null),[context,setContext]=useState('');
 const [preview,setPreview]=useState<AnswerPreview[]>([]),[message,setMessage]=useState(''),[error,setError]=useState(''),[generating,setGenerating]=useState(false);
 const alive=useRef(true),stop=useRef(false);
 useEffect(()=>{alive.current=true;void api(base+'/ai-settings').then(s=>{if(alive.current)setSettings(s);}).catch(e=>{if(alive.current)setError(e.message);});return()=>{alive.current=false;stop.current=true;};},[base]);
 const batches=aiBatches(questions,context),eligible=batches.reduce((n,b)=>n+b.length,0);
 async function generate(){
  stop.current=false;setGenerating(true);setError('');setPreview([]);
  let completed=0;const result:AnswerPreview[]=[];
  try{
   for(const batch of batches){
    if(!alive.current||stop.current)break;
    setMessage(`正在產生 AI 建議：${completed}／${eligible} 題`);
    const data=await api(base+'/ai-answers',{documentId,context,questions:batch.map(({id,prompt,groupKey,label})=>({id,prompt,groupKey,label}))});
    if(!alive.current)return;
    result.push(...data.suggestions.map((s:any)=>({...s,original:batch.find(q=>q.id===s.questionId)!})));
    completed+=batch.length;setPreview([...result]);
   }
   if(alive.current)setMessage(`已產生 ${completed} 題建議。請核對後採用；無法判斷的題目保留空白。`);
  }catch(e){if(alive.current){setError((e as Error).message);setMessage(`已完成 ${completed} 題，已取得的建議可繼續核對。`);}}
  finally{if(alive.current)setGenerating(false);}
 }
 return <section className="notice prep-ai" aria-label="AI 標準答案"><h4>AI 協助填入標準答案</h4>
  <p>產生建議後由老師確認。只處理未填答案的題目，既有答案與可接受寫法會保留。按下產生會將題目文字與下方背景送至 OpenAI，並使用你的 API 額度。</p>
  {settings&&!settings.configured&&<p>尚未啟用：請在根目錄 .env 設定 OPENAI_API_KEY，並重新啟動後端。</p>}
  {settings?.configured&&<p>模型：{settings.model} · 可產生 {eligible} 題，每批最多 20 題</p>}
  <label>補充教學背景（選填）<textarea maxLength={4000} rows={2} value={context} disabled={busy} placeholder="例如：國中自然科，使用臺灣教材名詞；只接受單一術語。" onChange={e=>setContext(e.target.value)}/></label>
  <button type="button" disabled={busy||!settings?.configured||!eligible} onClick={()=>void run(generate)}>{generating?'AI 產生中…':'AI 產生未填答案'}</button>
  {generating&&<button type="button" className="secondary" onClick={()=>{stop.current=true;setMessage('目前這批完成後停止，已產生的建議會保留。');}}>停止後續批次</button>}
  <p aria-live="polite">{message}</p>{error&&<p role="alert" className="error">{error}</p>}
  {!!preview.length&&<><h4>AI 建議預覽（尚未儲存）</h4><p>可修改答案及可接受寫法；將答案清空即可略過該題。題目或原答案若已變更，採用時會自動略過。</p>
   {preview.map((p,i)=><div className="question-field prep-ai-question" key={p.questionId}><strong>題組 {p.original.groupKey} · 小題 {p.original.label}</strong><p>{p.original.prompt}</p><p>{p.note}</p>
    <label>AI 建議答案 {i+1}<input maxLength={2000} value={p.primaryAnswer??''} disabled={busy} onChange={e=>setPreview(v=>v.map((x,n)=>n===i?{...x,primaryAnswer:e.target.value}:x))}/></label>
    <label>AI 可接受寫法 {i+1}（每行一個）<textarea value={p.accepted.join('\n')} maxLength={20000} disabled={busy} onChange={e=>setPreview(v=>v.map((x,n)=>n===i?{...x,accepted:e.target.value.split('\n')}:x))}/></label>
   </div>)}
   <button type="button" disabled={busy||!preview.some(p=>p.primaryAnswer?.trim())} onClick={()=>{const count=onApply(preview);setPreview([]);setMessage(`已帶入 ${count} 題。請按「儲存設定並確認預覽」完成儲存。`);}}>採用建議到答案欄</button>
   <button type="button" className="secondary" disabled={busy} onClick={()=>{setPreview([]);setMessage('已捨棄建議，答案欄未變更。');}}>捨棄建議</button>
  </>}
 </section>;
}
