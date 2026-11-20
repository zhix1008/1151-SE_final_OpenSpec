import React,{useState,useEffect,useRef} from 'react';
import { api } from './api';
import { QuestionText,type ClassroomQuestion } from './question-text';
import type { Actions } from './main';
export function Review({state,busy,command,run}:Actions&{state:any;command:(a:string,e?:any)=>Promise<void>}){
 const round=state.round;
 if(!round||round.status==='FINALIZED')return null;
 const questions:ClassroomQuestion[]=round.questions;
 const reviewing=round.status==='REVIEWING';
 const showList=!reviewing&&(round.status!=='OPEN'||!state.submissions?.length);
 const questionList=showList&&<section><h3>本題組題目</h3>{questions.map(q=><div key={q.id} className="question-field"><strong>小題 {q.label}</strong><QuestionText prompt={q.prompt}/></div>)}</section>;
 if(!['OPEN','REVIEWING'].includes(round.status))return questionList;
 return <>{questionList}<h3>收到 {state.submissions?.length??0} 組作答</h3>{state.submissions?.map((s:any)=><article className="submission" key={s.id}><h4>第 {s.rank} 順位 · {s.team_name} {s.disqualified&&'（已取消資格）'}</h4><div className="grid three">{questions.map(q=>{
  const a=s.answers.find((answer:any)=>answer.question_id===q.id);
  if(!a)return null;
  return <div key={q.id}><small>小題 {q.label}</small><QuestionText prompt={q.prompt}/><p className="answer">{a.raw_answer}</p><p>{a.final_verdict==='PENDING'?'待核對':a.final_verdict==='CORRECT'?'正確':'錯誤'} · {a.review_source==='teacher'?'老師覆核':'系統判定'}</p>{reviewing&&<div className="toolbar"><button disabled={busy} onClick={()=>void run(()=>command('verdict',{submissionId:s.id,questionId:a.question_id,verdict:'CORRECT'}))}>判正確</button><button className="secondary" disabled={busy} onClick={()=>void run(()=>command('verdict',{submissionId:s.id,questionId:a.question_id,verdict:'INCORRECT'}))}>判錯誤</button></div>}</div>;})}</div>{reviewing&&<button className="secondary" disabled={busy} onClick={()=>{const reason=prompt(s.disqualified?'恢復資格原因':'取消資格原因');if(reason)void run(()=>command('qualification',{submissionId:s.id,disqualified:!s.disqualified,reason}));}}>{s.disqualified?'恢復資格':'取消資格'}</button>}</article>)}
 {reviewing&&<><div className="notice"><strong>{state.candidate.pending?'尚有待核對，不能定案':state.candidate.winner?`候選：${state.candidate.winner.team_name} · 答對 ${state.candidate.threshold} 題`:'沒有組別答對'}</strong><p>每個題組獨立從全部答對往下找；同分採最早提交。</p></div><form onSubmit={e=>{e.preventDefault();const data=new FormData(e.currentTarget),answers=Object.fromEntries([...data.entries()].filter(([,v])=>String(v).trim()));void run(()=>command('supplement',{answers}));}}><h4>教師補答（留空時採用標準答案；無答案且無得標組則保留空白）</h4>{questions.map(q=><div key={q.id} className="question-field">
  <label htmlFor={'supplement-'+q.id}>小題 {q.label}</label><QuestionText id={'supplement-prompt-'+q.id} prompt={q.prompt}/>
  <input id={'supplement-'+q.id} aria-describedby={'supplement-prompt-'+q.id} name={q.id} defaultValue={state.supplements?.find((a:any)=>a.question_id===q.id)?.answer??''}/>
 </div>)}<button className="secondary" disabled={busy}>儲存教師補答</button></form><button disabled={busy||state.candidate.pending} onClick={()=>void run(()=>command('finalize'))}>確認定案</button>{!state.candidate.winner&&<><p>若不提供答案，可選擇留白定案；已儲存的補答與標準答案都不會帶入。</p><button className="secondary" disabled={busy||state.candidate.pending} onClick={()=>void run(()=>command('finalize',{leaveBlank:true}))}>留白定案（不補答）</button></>}</>}
 </>;
}
export function Student({who,state,online,run,busy,refresh}:Actions&{who:any;state:any;online:boolean;refresh:()=>Promise<void>}){
 const round=state.round,[draft,setDraft]=useState<Record<string,string>>({}),[now,setNow]=useState(Date.now()),[unknown,setUnknown]=useState<any>(null);
 const offset=useRef(0);useEffect(()=>{offset.current=state.serverTime-Date.now();},[state.serverTime]);
 useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),100);return()=>clearInterval(timer);},[]);
 const storage='quiz-pending-'+who.id+'-'+who.team_id+'-'+round?.id;
 useEffect(()=>{
  setDraft({});
  try{
   const legacy='quiz-pending-'+who.id+'-'+round?.id;
   const pending=localStorage.getItem(storage)??localStorage.getItem(legacy);
   if(pending){localStorage.setItem(storage,pending);localStorage.removeItem(legacy);}
   setUnknown(JSON.parse(pending??'null'));
  }catch{setUnknown(null);}
 },[storage]);
 useEffect(()=>{if(state.submission){localStorage.removeItem(storage);setUnknown(null);}},[state.submission?.id]);
 if(!round)return <div className="card">等待老師準備題目。</div>;
 if(round.status==='PREPARED')return <p className="card">等待老師開放本題組。</p>;
 const questions:ClassroomQuestion[]=round.questions;
 const cooldown=Math.max(0,Math.ceil((round.eligibleAt-now-offset.current)/1000));
 async function send(body:any){const request={...body,expectedTeamId:body.expectedTeamId??who.team_id};localStorage.setItem(storage,JSON.stringify(request));setUnknown(request);try{await api('/sessions/'+who.session_id+'/commands',request);localStorage.removeItem(storage);setUnknown(null);await refresh();}catch(e){if((e as any).code){localStorage.removeItem(storage);setUnknown(null);}throw e;}}
 if(state.submission)return <section className="card"><h3>本組已鎖定送出</h3><p>以下為伺服器接受的答案。</p>{questions.map(q=><div key={q.id} className="question-field">
  <strong>小題 {q.label}</strong><QuestionText prompt={q.prompt}/>
  <p className="answer">{state.submission.answers.find((a:any)=>a.question_id===q.id)?.raw_answer}</p>
 </div>)}</section>;
 return <form className="card" onSubmit={e=>{e.preventDefault();void run(()=>send(unknown??{requestId:crypto.randomUUID(),roundId:round.id,action:'submit',answers:draft}));}}><h3>和組員討論，一次送出完整題組</h3>{questions.map(q=><div key={q.id} className="question-field">
  <label htmlFor={'answer-'+q.id}>小題 {q.label}</label><QuestionText id={'prompt-'+q.id} prompt={q.prompt}/>
  <textarea id={'answer-'+q.id} aria-describedby={'prompt-'+q.id} required maxLength={2000} value={unknown?.answers[q.id]??draft[q.id]??''} disabled={!!unknown||round.status!=='OPEN'} onChange={e=>setDraft({...draft,[q.id]:e.target.value})}/>
 </div>)}{unknown&&<p className="notice">上次送出的結果尚待確認。重試會沿用同一份答案。</p>}<button disabled={busy||!online||(!unknown&&(round.status!=='OPEN'||cooldown>0))}>{busy?'送出中…':unknown?'查詢／重試原提交':cooldown>0?`冷卻中 · ${cooldown} 秒`:'送出本組答案'}</button><p>冷卻期間可先填寫；每位組員的草稿互相獨立。</p></form>;
}
