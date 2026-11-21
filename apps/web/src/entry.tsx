import { useEffect,useState } from 'react';
import { api,studentTab } from './api';
import {Icon} from './ui';
import type { Actions } from './main';

export function EntryScreen({initialTab='student',invite,busy,run,onStudent,onTeacher,onTabChange}:Actions&{initialTab?:'student'|'teacher';invite:string;onStudent:()=>Promise<void>;onTeacher:()=>Promise<void>;onTabChange:()=>void}){
 const [tab,setTab]=useState(initialTab);
 function select(value:'student'|'teacher'){setTab(value);onTabChange();}
 return <section className="entry-stage" aria-label="課堂入口"><div className="card entry-card">
  <div className="entry-tabs" role="tablist" aria-label="選擇身分">{(['student','teacher'] as const).map((value,index)=><button key={value} id={'entry-tab-'+value} type="button" role="tab" aria-selected={tab===value} aria-controls={'entry-panel-'+value} tabIndex={tab===value?0:-1} disabled={busy} onClick={()=>select(value)} onKeyDown={e=>{
   if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
   e.preventDefault();const next=e.key==='Home'?'student':e.key==='End'?'teacher':index===0?'teacher':'student';select(next);
   e.currentTarget.parentElement?.querySelector<HTMLButtonElement>('#entry-tab-'+next)?.focus();
  }}>{value==='student'?'我是學生':'我是老師'}</button>)}</div>
  <div id="entry-panel-student" role="tabpanel" aria-labelledby="entry-tab-student" hidden={tab!=='student'}><JoinRoom embedded role="student" invite={invite} busy={busy} run={run} login={onStudent}/></div>
  <div id="entry-panel-teacher" role="tabpanel" aria-labelledby="entry-tab-teacher" hidden={tab!=='teacher'}><TeacherPassword embedded busy={busy} run={run} verified={onTeacher}/></div>
 </div><a className="projector-entry" href="/projector"><Icon name="projector"/>開啟教室投影</a></section>;
}

export function TeacherPassword({busy,run,verified,embedded=false}:Actions&{verified:()=>Promise<void>;embedded?:boolean}){
 return <form className={embedded?'entry-form':'card student-join'} onSubmit={e=>{
  e.preventDefault();const form=new FormData(e.currentTarget);
  void run(async()=>{await api('/teacher/login',{username:form.get('username'),password:form.get('password')},'POST','teacher');await verified();});
 }}>
  <h2>老師登入</h2>
  <label>老師帳號<input name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} required maxLength={64}/></label>
  <label>老師密碼<input type="password" name="password" autoComplete="current-password" required maxLength={1024}/></label>
  <button className="join-submit" disabled={busy}>登入老師端</button>
 </form>;
}

type Room={id:string;title:string;status:'PREPARED'|'ACTIVE'|'COMPLETED';created_at:string};
export function TeacherLobby({busy,run,enter,removed}:Actions&{enter:()=>Promise<void>;removed:(id:string)=>void}){
 const [rooms,setRooms]=useState<Room[]|null>(null);
 async function reload(){setRooms(await api('/teacher/rooms'));}
 useEffect(()=>{void run(reload);},[]);
 return <div className="grid two"><form className="card" onSubmit={e=>{
  e.preventDefault();const title=new FormData(e.currentTarget).get('title');
  void run(async()=>{await api('/sessions',{title});await enter();});
 }}>
  <h2>建立教室</h2><label>活動名稱<input name="title" required maxLength={120}/></label><button disabled={busy}>建立教室</button>
 </form><section className="card"><h2>我的教室</h2>
 {rooms===null?<p>載入教室中…</p>:!rooms.length?<p>尚未建立教室。</p>:rooms.map(room=><article className="room-row" key={room.id}>
  <h3>{room.title}</h3><small>{{PREPARED:'準備中',ACTIVE:'進行中',COMPLETED:'已完成'}[room.status]} · {'建立於 '+new Date(room.created_at).toLocaleString('zh-TW',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false})}</small>
  <div><button disabled={busy} onClick={()=>void run(async()=>{await api('/teacher/rooms/'+room.id+'/resume',{});await enter();})}>恢復主持</button>
  <button className="danger" disabled={busy} onClick={()=>{
   if(confirm('永久刪除「'+room.title+'」及其分組、學習單和作答紀錄？'))void run(async()=>{
    await api('/teacher/rooms/'+room.id,{},'DELETE');removed(room.id);await reload();
   });
  }}>刪除教室</button></div>
 </article>)}</section></div>;
}

export function JoinRoom({role,invite,busy,run,login,embedded=false}:Actions&{role:'student'|'projector';invite:string;login:()=>Promise<void>;embedded?:boolean}){
 const student=role==='student';
 const [code,setCode]=useState(invite),[name,setName]=useState('');
 return <div className={embedded?'entry-form-wrap':'join-stage'}><form className={embedded?'entry-form':'card student-join'} onSubmit={event=>{
  event.preventDefault();const form=new FormData(event.currentTarget);
  void run(async()=>{
   await api('/join',{code:String(form.get('code')).trim(),...(student?{name:String(form.get('name')).trim()}:{})},'POST',role);
   if(student)sessionStorage.setItem('quiz-student-name-'+studentTab(),String(form.get('name')).trim());
   await login();
  });
 }}>
  <h2>{student?'學生加入課堂':'投影加入課堂'}</h2>
  <label>{student?'組別加入碼':'投影加入碼'}<input className="join-code" name="code" value={code} onChange={e=>setCode(e.target.value)} placeholder="請輸入 6 位數加入碼" inputMode="numeric" required autoCapitalize="none" spellCheck={false}/></label>
  {student&&<label>你的名稱<input name="name" value={name} onChange={e=>setName(e.target.value)} placeholder="請輸入姓名或暱稱" required maxLength={80}/></label>}
  <button className="join-submit" disabled={busy||!code.trim()||(student&&!name.trim())}>加入課堂</button>
 {!embedded&&<a className="back-link" href="/">返回身分選擇</a>}</form></div>;
}

export function StudentInvite({code}:{code:string}){
 const [copied,setCopied]=useState(false),[manual,setManual]=useState(false);
 const link=new URL('/student',window.location.origin);
 link.hash=new URLSearchParams({code}).toString();
 return <>
  <button className="secondary" onClick={async()=>{
   try{await navigator.clipboard.writeText(link.href);setCopied(true);}
   catch{setManual(true);}
  }}>{copied?'已複製加入連結':'複製學生加入連結'}</button>
  {manual&&<label>學生加入連結<input readOnly value={link.href} onFocus={e=>e.currentTarget.select()}/></label>}
 </>;
}
