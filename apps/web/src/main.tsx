import React,{useState,useEffect,useRef} from 'react';
import { createRoot } from 'react-dom/client';
import { io } from 'socket.io-client';
import { api,acceptSnapshot,pageRole,studentTab } from './api';
import { EntryScreen,TeacherLobby,JoinRoom } from './entry';
import { TeacherAccounts,type TeacherAccount } from './teacher-accounts';
import { GroupManagement } from './group-management';
import { Preparation } from './prepare';
import { Student,Review } from './roles';
import { QuestionText } from './question-text';
import {QuestionProgress,Leaderboard} from './classroom-summary';
import './style.css';
import {ConnectionStatus} from './ui';
import {GoogleExport} from './google-export';
export const statuses:Record<string,string>={PREPARED:'等待開題',OPEN:'搶答中',REVIEWING:'老師審核中',FINALIZED:'已定案',INTERRUPTED:'服務中斷，等待老師處理',VOID:'已作廢',COMPLETED:'活動完成',ACTIVE:'活動進行中'};
export type Actions={busy:boolean;run:(fn:()=>Promise<unknown>)=>Promise<void>};
type TeacherView='classroom'|'groups'|'rooms';
function teacherView():TeacherView{
 const value=new URLSearchParams(location.search).get('view');
 return value==='groups'||value==='rooms'?value:'classroom';
}
if(location.pathname==='/'&&new URLSearchParams(location.search).has('google')){
 history.replaceState(null,'','/teacher'+location.search);
}
function App(){
 const [checkingIdentity,setCheckingIdentity]=useState(true);
 const [googleReturn]=useState(()=>new URLSearchParams(window.location.search).get('google'));
 const [who,setWho]=useState<any>(null),[state,setState]=useState<any>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[online,setOnline]=useState(false),[health,setHealth]=useState('正在檢查服務連線');
 const latest=useRef<any>(null),number=useRef(0);
 const [role,setRole]=useState(pageRole);
 const enteredRole=useRef<'student'|'teacher'|null>(null);
 const [account,setAccount]=useState<TeacherAccount|null>(null),[view,setView]=useState<TeacherView>(teacherView),[settings,setSettings]=useState(false);
 const manage=view==='rooms',groups=view==='groups';
 function navigate(view:TeacherView,replace=false){
  const path=view==='classroom'?'/teacher':'/teacher?view='+view;
  if(location.pathname+location.search!==path)history[replace?'replaceState':'pushState'](null,'',path);
  setView(view);setSettings(false);
 }
 useEffect(()=>{
  const restoreView=()=>{setRole(pageRole());setView(teacherView());setSettings(false);};
  window.addEventListener('popstate',restoreView);
  return ()=>window.removeEventListener('popstate',restoreView);
 },[]);
 const [invite]=useState(()=>new URLSearchParams(location.hash.slice(1)).get('code')??'');
 async function refresh(id=who?.session_id){
  if(!id)return;
  const serial=++number.current,value=await api('/sessions/'+id+'/state');
  if(serial!==number.current)return;
  if(value.role==='student'&&latest.current?.teamId!==value.teamId){
   latest.current=null;
   setWho((current:any)=>current?.session_id===id&&current.team_id!==value.teamId?{...current,team_id:value.teamId}:current);
  }
  latest.current=acceptSnapshot(latest.current,value);setState(latest.current);
 }
 async function login(restore=false,destination?:TeacherView){
  try{
   if(!role)return;
   if(role==='teacher'){
    if(restore&&new URLSearchParams(location.search).has('signin'))return;
    const access=await api('/teacher/access');setAccount(access.account);
    if(!access.authenticated){setWho(null);setState(null);return;}
   }
   if(restore&&role==='student'&&(new URLSearchParams(location.hash.slice(1)).has('code')||new URLSearchParams(location.search).has('join')))return;
   const me=await api('/me');
   if(me.role!==role||pageRole()!==role)return;
   latest.current=null;setState(null);setWho(me);
   if(role==='teacher')navigate(destination??(restore?teacherView():'classroom'),true);
   else history.replaceState(null,'','/'+role);
   await refresh(me.session_id);
  }catch(e){
   setWho(null);latest.current=null;setState(null);setOnline(false);
   if((e as {code?:string}).code!=='UNAUTHORIZED')setError((e as Error).message);
  }finally{setCheckingIdentity(false);}
 }
 useEffect(()=>{void api('/health').then(()=>setHealth('系統已連線')).catch(()=>setHealth('服務尚未就緒'));},[]);
 useEffect(()=>{
  const entered=enteredRole.current;enteredRole.current=null;
  ++number.current;latest.current=null;setWho(null);setState(null);setOnline(false);setCheckingIdentity(true);setAccount(null);
  void login(!entered,entered==='teacher'?'rooms':undefined);
 },[role]);
 useEffect(()=>{if(!who)return;const socket=io({transports:['websocket'],auth:{view:who.role,...(who.role==='student'?{studentTab:studentTab()}:{})}});socket.on('connect',()=>{void refresh().then(()=>setOnline(true)).catch(e=>setError(e.message));});socket.on('disconnect',reason=>{setOnline(false);if(reason==='io server disconnect')void login();});socket.on('connect_error',e=>{setOnline(false);if(e.message==='UNAUTHORIZED')void login();});socket.on('state.changed',(e:{viewVersion:number})=>{if(e.viewVersion>(latest.current?.viewVersion??-1))void refresh().catch(e=>setError(e.message));});return()=>{socket.disconnect();};},[who?.id,who?.team_id]);
 function showError(e:Error&{code?:string}){
  if(role==='teacher'&&e.code==='TEACHER_LOGIN_REQUIRED'){
   setAccount(null);setWho(null);setState(null);latest.current=null;navigate('rooms',true);
  }
  setError(e.message);
 }
 async function run(work:()=>Promise<unknown>){setBusy(true);setError('');try{await work();}catch(e){showError(e as Error);}finally{setBusy(false);}}
 async function command(action:string,extra:any={}){await api('/sessions/'+who.session_id+'/commands',{action,requestId:crypto.randomUUID(),expectedVersion:state.version,roundId:state.round?.id,...extra});await refresh();}
 async function enterRole(next:'student'|'teacher'){
  if(role===next){if(next==='teacher'){navigate('rooms',true);await login(true);}else await login();return;}
  ++number.current;latest.current=null;setWho(null);setState(null);setOnline(false);setCheckingIdentity(true);setSettings(false);
  enteredRole.current=next;history.pushState(null,'',next==='teacher'?'/teacher?view=rooms':'/student');setView(next==='teacher'?'rooms':'classroom');setRole(next);
 }
 const entry=<EntryScreen key={role??'home'} initialTab={role==='teacher'?'teacher':'student'} invite={invite} busy={busy} run={run} onStudent={()=>enterRole('student')} onTeacher={()=>enterRole('teacher')} onTabChange={()=>setError('')}/>;
 let content;
 if(!role)content=entry;
 else if(checkingIdentity)content=<p>讀取教室…</p>;
 else if(role==='teacher'&&!account)content=entry;
 else if(role==='teacher'&&account&&settings)content=<TeacherAccounts account={account} onUpdate={setAccount} busy={busy} run={run}/>;
 else if(role==='teacher'&&(!who||manage))content=<TeacherLobby busy={busy} run={run} enter={login} removed={id=>{if(who?.session_id===id){++number.current;latest.current=null;setWho(null);setState(null);}}}/>;
 else if(!who&&role!=='teacher')content=role==='student'?entry:<JoinRoom role={role} invite={invite} busy={busy} run={run} login={login}/>;
 else if(!state)content=<p>讀取教室…</p>;
 const groupPanel=role==='teacher'&&who&&state&&groups&&!settings&&!manage;
 return <main className={'shell '+(who?.role==='projector'?'projector':'')+(!who?' join-shell':'')}><header>
  <h1><a className="brand-home" href="/" onClick={e=>{
   if(who?.role==='teacher'&&!window.confirm('返回首頁？目前教室會保留，之後可重新登入恢復主持。')){e.preventDefault();return;}
   if(who?.role==='student'&&!window.confirm('離開目前課堂並返回首頁？尚未送出的草稿可能遺失。')){e.preventDefault();return;}
   if(role==='teacher'&&account){e.preventDefault();void run(async()=>{await api('/teacher/logout',{});location.assign('/');});}
  }}>課堂即時搶答</a></h1>
  <div className="classroom-links">
   {role==='teacher'&&account&&<>
    <button className="secondary" aria-current={manage&&!settings?'page':undefined} onClick={()=>navigate('rooms')}>教室管理</button>
    <button className="secondary" disabled={!who} aria-current={groups&&!settings?'page':undefined} onClick={()=>navigate('groups')}>分組管理</button>
    <button className="secondary" aria-pressed={settings} onClick={()=>{setError('');setSettings(!settings);}}>帳號設定</button>
    <a className="room-nav student-entry" href="/student" target="_blank" rel="noopener noreferrer">學生端入口 ↗</a>
   </>}
   {who?.role==='student'&&<a className="room-nav" href="/student?join" onClick={e=>{if(!window.confirm('切換組別或離開目前課堂？尚未送出的草稿可能遺失。'))e.preventDefault();}}>切換組別 / 離開</a>}
   <ConnectionStatus connected={who?online:health==='系統已連線'}>{who?(online?'系統已連線':'連線中斷，暫停送出'):health}</ConnectionStatus>
  </div>
 </header>{role==='teacher'&&account&&(groups||manage||settings)&&<div className="classroom-return"><button className="secondary" onClick={()=>navigate(who?'classroom':'rooms')}>{who?'返回教室':'返回老師頁'}</button></div>}{error&&<div role="alert" className="error">{error}</div>}
 {groupPanel&&<GroupManagement session={who.session_id} title={state.title} version={state.viewVersion} run={run} busy={busy} refresh={refresh}/>}
 {content??<div hidden={!!groupPanel}><div className="section-title"><div className="activity-heading"><h2>{state.title}</h2>{who.role==='student'&&<div className="student-badges"><span>我的組別：{state.teamName}</span><span>{sessionStorage.getItem('quiz-student-name-'+studentTab())??'學生'}</span></div>}</div><span>{statuses[state.status]} · {who.role==='teacher'?'老師':who.role==='student'?'學生':'投影'}</span></div>
 {who.role==='teacher'&&state.status==='PREPARED'?<Preparation openGroups={()=>navigate('groups')} who={who} state={state} busy={busy} run={run} refresh={refresh} googleReturn={googleReturn}/>:<>{state.round&&<section className="round-title"><p>目前題組</p><h2>{state.round.label}</h2><span>{statuses[state.round.status]}</span></section>}{state.round&&<QuestionProgress progress={state.progress}/>}
 {who.role==='teacher'&&<section className="card"><div className="toolbar">{state.canReturnToPreparation&&<button className="secondary" disabled={busy} onClick={()=>void run(async()=>{await api('/sessions/'+who.session_id+'/return-to-preparation',{expectedVersion:state.version});await refresh();})}>返回準備頁</button>}{state.round?.status==='PREPARED'&&<button disabled={busy||!online} onClick={()=>void run(()=>command('open'))}>開放搶答</button>}{state.round?.status==='OPEN'&&<button disabled={busy||!online} onClick={()=>void run(()=>command('close'))}>結束搶答，開始審核</button>}{state.round?.status==='INTERRUPTED'&&<><button disabled={busy} onClick={()=>void run(()=>command('recover',{recovery:'review'}))}>保留作答並續審</button><button disabled={busy} onClick={()=>{if(confirm('作廢本次搶答並建立新嘗試？'))void run(()=>command('recover',{recovery:'restart'}));}}>作廢並重新開題</button></>}</div><Review state={state} busy={busy} run={run} command={command}/></section>}
 {who.role==='student'&&<Student key={who.team_id} who={who} state={state} online={online} busy={busy} run={run} refresh={refresh}/>}
 {who.role==='projector'&&<section><h3>已作答 {state.teams?.filter((t:any)=>t.submitted).length??0}／{state.teams?.length??0} 組</h3><div className="grid teams">{state.teams?.map((t:any)=><article className={'card '+(t.submitted?'submitted':'')} key={t.id}><h3>{t.name}</h3><p>{t.submitted?'已鎖定送出':'等待作答'}</p>{t.submitted&&<strong>{(Number(t.offset_ms)/1000).toFixed(3)} 秒</strong>}</article>)}</div></section>}</>}
 {state.status!=='PREPARED'&&who.role!=='projector'&&state.leaderboard&&<Leaderboard rows={state.leaderboard} progress={state.progress} teamId={who.role==='student'?who.team_id:undefined}/>}
 {!!state.results?.length&&<section className="card"><h3>已定案答案</h3><div className="grid results">{state.results.map((r:any)=><article key={r.round_id+r.question_id}><small>題組 {r.label} · 小題 {r.question_label}</small>{who.role!=='projector'&&<QuestionText prompt={r.prompt}/>}<p className="answer">{r.source==='unanswered'?'（留白）':r.answer}</p><p>{{student:'學生答案',teacher_correction:'教師補正',teacher_no_winner:'教師提供答案（無組別答對）',unanswered:'未補答（無組別答對）'}[r.source as string]}</p><small>{r.winning_team?'得標組：'+r.winning_team:'無組別得標'}</small></article>)}</div></section>}
 {who.role==='teacher'&&<section className="card"><h3>活動結果匯出</h3><p>{state.status==='COMPLETED'?'完整結果':'活動尚未完成，匯出會標記為部分結果。'}</p><div className="toolbar">{[['notes','完成版學習單'],['submissions','作答紀錄 CSV'],['final-answers','最終答案 CSV']].filter(([format])=>format!=='notes'||state.documentFormat!=='google').map(([format,label])=><button className="secondary" disabled={busy} key={format} onClick={()=>void run(async()=>{const job=await api('/sessions/'+state.sessionId+'/exports',{requestId:crypto.randomUUID(),format});window.location.assign('/api/exports/'+job.id);})}>{label}</button>)}</div>{state.documentFormat==='google'&&<GoogleExport busy={busy} run={run}/>}</section>}</div>}
 {who&&who.role!=='student'&&<footer>依伺服器收到完整作答的時間排序 · 每組每回合僅一次有效提交</footer>}</main>;
}
createRoot(document.getElementById('root')!).render(<App/>);
