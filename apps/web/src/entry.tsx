import { useEffect,useState } from 'react';
import { api } from './api';
import type { Actions } from './main';

export function RoleChooser(){
 return <section className="role-selection">
  <h2>選擇你的身分</h2>
  <nav aria-label="課堂入口">
   <a href="/teacher?signin"><strong>我是老師</strong><span>建立或主持教室</span></a>
   <a href="/student"><strong>我是學生</strong><span>加入組別並參與搶答</span></a>
  </nav>
  <a className="projector-entry" href="/projector">開啟教室投影</a>
 </section>;
}

export function TeacherPassword({busy,run,verified}:Actions&{verified:()=>Promise<void>}){
 return <form className="card student-join" onSubmit={e=>{
  e.preventDefault();const form=new FormData(e.currentTarget);
  void run(async()=>{await api('/teacher/login',{username:form.get('username'),password:form.get('password')});await verified();});
 }}>
  <h2>老師登入</h2>
  <label>老師帳號<input name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} required maxLength={64}/></label>
  <label>老師密碼<input type="password" name="password" autoComplete="current-password" required maxLength={1024}/></label>
  <button disabled={busy}>登入老師端</button>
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
  <h3>{room.title}</h3><small>{{PREPARED:'準備中',ACTIVE:'進行中',COMPLETED:'已完成'}[room.status]} · {new Date(room.created_at).toLocaleString('zh-TW')}</small>
  <div><button disabled={busy} onClick={()=>void run(async()=>{await api('/teacher/rooms/'+room.id+'/resume',{});await enter();})}>恢復主持</button>
  <button className="secondary" disabled={busy} onClick={()=>{
   if(confirm('永久刪除「'+room.title+'」及其分組、學習單和作答紀錄？'))void run(async()=>{
    await api('/teacher/rooms/'+room.id,{},'DELETE');removed(room.id);await reload();
   });
  }}>刪除教室</button></div>
 </article>)}</section></div>;
}

export function JoinRoom({role,invite,busy,run,login}:Actions&{role:'student'|'projector';invite:string;login:()=>Promise<void>}){
 const student=role==='student';
 return <form className="card student-join" onSubmit={event=>{
  event.preventDefault();const form=new FormData(event.currentTarget);
  void run(async()=>{
   await api('/join',{code:String(form.get('code')).trim(),...(student?{name:String(form.get('name')).trim()}:{})});
   await login();
  });
 }}>
  <h2>{student?'學生加入課堂':'投影加入課堂'}</h2>
  <label>{student?'組別加入碼':'投影加入碼'}<input name="code" defaultValue={invite} placeholder="6 位數字" inputMode="numeric" required autoCapitalize="none" spellCheck={false}/></label>
  {student&&<label>你的名稱<input name="name" required maxLength={80}/></label>}
  <button disabled={busy}>加入課堂</button>
 </form>;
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
