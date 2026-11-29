import './style.css';
import './teacher-workspace.css';
import React,{useState,useEffect,useRef} from 'react';
import { createRoot } from 'react-dom/client';
import { io } from 'socket.io-client';
import { api,acceptSnapshot,joinProjection,pageRole,projectorTab,studentTab } from './api';
import { teacherDownload,teacherTab } from './teacher-window';
import { EntryScreen,JoinRoom } from './entry';
import { TeacherLobby } from './teacher-lobby';
import { TeacherNavigation, type TeacherView } from './teacher-navigation';
import { TeacherAccounts,type TeacherAccount } from './teacher-accounts';
import { GroupManagement } from './group-management';
import { Preparation } from './prepare';
import { LiveClassroom } from './live-classroom';
import { ActivityResults } from './activity-results';
import { FinalAnswers } from './final-answers';
import {QuestionProgress,Leaderboard} from './classroom-summary';
import {ConnectionStatus,Icon} from './ui';
import {GoogleExport} from './google-export';
export const statuses:Record<string,string>={PREPARED:'等待開題',OPEN:'搶答中',REVIEWING:'老師審核中',FINALIZED:'已定案',INTERRUPTED:'服務中斷，等待老師處理',VOID:'已作廢',COMPLETED:'活動完成',ACTIVE:'活動進行中'};
export type Actions={busy:boolean;run:(fn:()=>Promise<unknown>)=>Promise<void>};
function teacherView():TeacherView{
 const value=new URLSearchParams(location.search).get('view');
 return value==='groups'||value==='rooms'||value==='settings'?value:'classroom';
}
if(location.pathname==='/'&&new URLSearchParams(location.search).has('google')){
 history.replaceState(null,'','/teacher'+location.search);
}
function App(){
 const [checkingIdentity,setCheckingIdentity]=useState(true);
 const [googleReturn]=useState(()=>new URLSearchParams(window.location.search).get('google'));
 const [who,setWho]=useState<any>(null),[state,setState]=useState<any>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[online,setOnline]=useState(false),[health,setHealth]=useState('正在檢查服務連線');
 const latest=useRef<any>(null),number=useRef(0);
 const [prepModified,setPrepModified]=useState(false);
 const [role,setRole]=useState(pageRole);
 const enteredRole=useRef<'student'|'teacher'|null>(null);
 const [account,setAccount]=useState<TeacherAccount|null>(null),[view,setView]=useState<TeacherView>(teacherView);
 const manage=view==='rooms',groups=view==='groups',settings=view==='settings';
 function navigate(view:TeacherView,replace=false){
  const path=view==='classroom'?'/teacher':'/teacher?view='+view;
  if(location.pathname+location.search!==path){
   history[replace?'replaceState':'pushState'](null,'',path);
   if(!replace)window.scrollTo(0,0);
  }
  setView(view);
 }
 useEffect(()=>{
  const restoreView=()=>{setRole(pageRole());setView(teacherView());};
  window.addEventListener('popstate',restoreView);
  return ()=>window.removeEventListener('popstate',restoreView);
 },[]);
 const [invite]=useState(()=>new URLSearchParams(location.hash.slice(1)).get('code')??'');
 useEffect(()=>{
  if(role!=='projector')return;
  const openInvite=()=>{if(new URLSearchParams(location.hash.slice(1)).has('code'))location.reload();};
  window.addEventListener('hashchange',openInvite);
  return ()=>window.removeEventListener('hashchange',openInvite);
 },[role]);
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
   if(restore&&role==='projector'){
    if(new URLSearchParams(location.hash.slice(1)).has('code'))await joinProjection(invite);
    else if(!projectorTab()||new URLSearchParams(location.search).has('join'))return;
   }
   const me=await api('/me');
   if(me.role!==role||pageRole()!==role)return;
   latest.current=null;setState(null);setWho(me);
   if(role==='teacher')navigate(destination??(restore?teacherView():'classroom'),true);
   else if(role==='student')history.replaceState(null,'','/student');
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
 useEffect(()=>{if(!who)return;const socket=io({transports:['websocket'],auth:{view:who.role,...(who.role==='student'?{studentTab:studentTab()}:who.role==='teacher'?{teacherTab:teacherTab()}:{projectorTab:projectorTab()})}});socket.on('connect',()=>{void refresh().then(()=>setOnline(true)).catch(e=>setError(e.message));});socket.on('disconnect',reason=>{setOnline(false);if(reason==='io server disconnect')void login();});socket.on('connect_error',e=>{setOnline(false);if(e.message==='UNAUTHORIZED')void login();});socket.on('state.changed',(e:{viewVersion:number})=>{if(e.viewVersion>(latest.current?.viewVersion??-1))void refresh().catch(e=>setError(e.message));});return()=>{socket.disconnect();};},[who?.id,who?.team_id]);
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
  ++number.current;latest.current=null;setWho(null);setState(null);setOnline(false);setCheckingIdentity(true);
  enteredRole.current=next;history.pushState(null,'',next==='teacher'?'/teacher?view=rooms':'/student');setView(next==='teacher'?'rooms':'classroom');setRole(next);
 }
 const entry=<EntryScreen key={role??'home'} initialTab={role==='teacher'?'teacher':'student'} invite={invite} busy={busy} run={run} onStudent={()=>enterRole('student')} onTeacher={()=>enterRole('teacher')} onTabChange={()=>setError('')}/>;
 let content;
 if(!role)content=entry;
 else if(checkingIdentity)content=<p>讀取教室…</p>;
 else if(role==='teacher'&&!account)content=entry;
 else if(role==='teacher'&&account&&settings)content=<TeacherAccounts account={account} onUpdate={setAccount} busy={busy} run={run}/>;
 else if(role==='teacher'&&(!who||manage))content=<TeacherLobby busy={busy} run={run} enter={login}
  currentRoomId={who?.session_id} returnToRoom={()=>navigate('classroom')}
  canSwitch={()=>!prepModified||window.confirm('目前教室的題目設定尚未儲存。要捨棄修改並切換教室嗎？')}
  removed={id=>{if(who?.session_id===id){++number.current;latest.current=null;setWho(null);setState(null);}}}/>;
 else if(!who&&role!=='teacher')content=role==='student'?entry:<JoinRoom role={role} invite={invite} busy={busy} run={run} login={login}/>;
 else if(!state)content=<p>讀取教室…</p>;
 const groupPanel=role==='teacher'&&who&&state&&groups&&!settings&&!manage;
 const teacherWorkspace=role==='teacher'&&!!account;
 const activeView=settings?'settings':manage||!who?'rooms':groups?'groups':'classroom';
 const connection=<ConnectionStatus connected={who?online:health==='系統已連線'}>{who?(online?'系統已連線':'連線中斷，暫停送出'):health}</ConnectionStatus>;

 const completed=state?.status==='COMPLETED';
 const awardsRef=useRef<HTMLDivElement>(null);
 const viewingAwards=completed&&!content&&!groupPanel;
 useEffect(()=>{
  if(!viewingAwards)return;
  const heading=awardsRef.current?.querySelector('h2');
  if(heading){
   heading.tabIndex=-1;
   heading.focus({preventScroll:true});
   if(!['#settlement-ranking','#settlement-answers','#settlement-export'].includes(location.hash))window.scrollTo(0,0);
  }
 },[viewingAwards,state?.sessionId]);
 const roundDetails=who&&state&&<>
 {completed&&state.leaderboard&&<div id="settlement-ranking"><Leaderboard rows={state.leaderboard} progress={state.progress} teamId={who.role==='student'?who.team_id:undefined}/></div>}
 {(completed||who.role==='projector')&&!!state.results?.length&&<FinalAnswers results={state.results} id="settlement-answers"/>}
 {who.role==='teacher'&&<section className="card export-panel" id="settlement-export">
   <h3>活動結果匯出</h3><p>{completed?'完整結果':'活動尚未完成，匯出會標記為部分結果。'}</p>
   <div className="toolbar">{[['notes','完成版學習單'],['submissions','作答紀錄 CSV'],['final-answers','最終答案 CSV']]
     .filter(([format])=>format!=='notes'||state.documentFormat!=='google')
     .map(([format,label])=><button className="secondary" disabled={busy} key={format} onClick={()=>void run(async()=>{
       const job=await api('/sessions/'+state.sessionId+'/exports',{requestId:crypto.randomUUID(),format});
       window.location.assign(teacherDownload('/exports/'+job.id));
     })}>{label}</button>)}</div>
   {state.documentFormat==='google'&&<GoogleExport busy={busy} run={run}/>}
 </section>}
 </>;
 const brand=<h1><a className="brand-home" href="/" onClick={e=>{
   if(who?.role==='teacher'&&!window.confirm(prepModified?'返回首頁並登出？未儲存的題目設定會遺失。':'返回首頁？目前教室會保留，之後可重新登入恢復主持。')){e.preventDefault();return;}
   if(who?.role==='student'&&!window.confirm('離開目前課堂並返回首頁？尚未送出的草稿可能遺失。')){e.preventDefault();return;}
   if(role==='teacher'&&account){e.preventDefault();void run(async()=>{await api('/teacher/logout',{});location.assign('/');});}
  }}><span className="brand-mark" aria-hidden="true"><Icon name={teacherWorkspace?'chat':'buzzer'}/></span>課堂即時搶答</a></h1>;
 return <main className={'shell '+(teacherWorkspace?'teacher-shell':who?.role==='projector'?'projector':!who?'join-shell':'')}>
 {teacherWorkspace ? <TeacherNavigation brand={brand} connection={connection} username={account.username} isAdmin={account.is_admin} view={activeView}
   hasRoom={!!who} roomTitle={state?.title} navigate={next=>{setError('');navigate(next);}}/>
 : <header>{brand}<nav className="classroom-links" aria-label="教室導覽">
   {who?.role==='projector'&&<a className="room-nav" href="/projector?join">切換投影場次</a>}
   {who?.role==='student'&&<a className="room-nav" href="/student?join" onClick={e=>{if(!window.confirm('切換組別或離開目前課堂？尚未送出的草稿可能遺失。'))e.preventDefault();}}>切換組別 / 離開</a>}
   {connection}
  </nav></header>}
 <div className={teacherWorkspace?'workspace-content':'role-content'} data-panel={teacherWorkspace?activeView:undefined}>
 {teacherWorkspace&&(settings||(who&&(groups||manage)))&&<nav className="workspace-back" aria-label="頁面導覽">
   <button type="button" onClick={()=>navigate(who?'classroom':'rooms')}><Icon name="previous"/>{who?'返回教室':'返回我的教室'}</button>
   {settings&&<><span aria-hidden="true">/</span><span aria-current="page">帳號設定</span></>}
 </nav>}
 {error&&<div role="alert" className="error">{error}</div>}
 {groupPanel&&<GroupManagement session={who.session_id} title={state.title} version={state.viewVersion} run={run} busy={busy} refresh={refresh}/>}
 {content}
 {who&&state&&(!content||(account&&who.role==='teacher'&&state.status==='PREPARED'))&&<div key={state.sessionId} hidden={!!content||!!groupPanel}><div className="section-title"><div className="activity-heading">{who.role==='teacher'&&<span className="current-room-badge">目前教室</span>}<h2>{state.title}</h2>{who.role==='student'&&<div className="student-badges"><span>我的組別：{state.teamName}</span><span>{sessionStorage.getItem('quiz-student-name-'+studentTab())??'學生'}</span></div>}</div><span>{statuses[state.status]} · {who.role==='teacher'?'老師':who.role==='student'?'學生':'投影'}</span></div>
 {completed ? <div ref={awardsRef}><ActivityResults rows={state.leaderboard??[]} progress={state.progress} teamId={who.role==='student'?who.team_id:undefined}>
   <nav className="result-links" aria-label="結算頁導覽">
     <a href="#settlement-ranking">完整排名</a>
     {!!state.results?.length&&<a href="#settlement-answers">已定案答案</a>}
     {who.role==='teacher'&&<a href="#settlement-export">活動結果匯出</a>}
   </nav>
   <QuestionProgress progress={state.progress}/>
   {roundDetails}
 </ActivityResults></div> : who.role==='teacher'&&state.status==='PREPARED'
   ? <Preparation openGroups={()=>navigate('groups')} onDraftChange={setPrepModified} who={who} state={state} busy={busy} run={run} refresh={refresh} googleReturn={googleReturn}/>
   : <LiveClassroom key={state.round?.id} who={who} state={state} online={online} busy={busy} run={run} command={command} refresh={refresh}/>}
 {!completed&&roundDetails}</div>}
 {who&&who.role!=='student'&&!content&&<footer>依伺服器收到完整作答的時間排序 · 每組每回合僅一次有效提交</footer>}</div></main>;
}
createRoot(document.getElementById('root')!).render(<App/>);
