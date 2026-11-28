import { useRef,useState } from 'react';
import { api,joinProjection,studentTab } from './api';
import {Icon} from './ui';
import type { Actions } from './main';

export function EntryScreen({initialTab='student',invite,busy,run,onStudent,onTeacher,onTabChange}:Actions&{initialTab?:'student'|'teacher';invite:string;onStudent:()=>Promise<void>;onTeacher:()=>Promise<void>;onTabChange:()=>void}){
 const [tab,setTab]=useState(initialTab);
 function select(value:'student'|'teacher'){setTab(value);onTabChange();}
 return <section className="entry-stage" aria-label="課堂入口">
  <div className="entry-ticket">
   <div className="entry-cover">
    <div className="entry-title"><h2>課堂聯賽</h2><p>和隊友一起填答學習單，看看本組能答對幾題。</p></div>
    <div className="buzzer-art" aria-hidden="true"><div className="arena-rings"/><div className="buzzer-base"><div className="buzzer-lip"/><div className="buzzer-cap"/></div></div>
   </div>
   <div className="card entry-card">
  <div className="entry-tabs" role="tablist" aria-label="選擇身分">{(['student','teacher'] as const).map((value,index)=><button key={value} id={'entry-tab-'+value} type="button" role="tab" aria-selected={tab===value} aria-controls={'entry-panel-'+value} tabIndex={tab===value?0:-1} disabled={busy} onClick={()=>select(value)} onKeyDown={e=>{
   if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
   e.preventDefault();const next=e.key==='Home'?'student':e.key==='End'?'teacher':index===0?'teacher':'student';select(next);
   e.currentTarget.parentElement?.querySelector<HTMLButtonElement>('#entry-tab-'+next)?.focus();
  }}><Icon name={value}/>{value==='student'?'我是學生':'我是老師'}</button>)}</div>
  <div id="entry-panel-student" role="tabpanel" aria-labelledby="entry-tab-student" hidden={tab!=='student'}><JoinRoom embedded role="student" invite={invite} busy={busy} run={run} login={onStudent}/></div>
  <div id="entry-panel-teacher" role="tabpanel" aria-labelledby="entry-tab-teacher" hidden={tab!=='teacher'}><TeacherPassword embedded busy={busy} run={run} verified={onTeacher}/></div>
   <a className="projector-entry" href="/projector?join"><Icon name="projector"/>開啟教室投影</a>
  </div></div></section>;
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

export function JoinRoom({role,invite,busy,run,login,embedded=false}:Actions&{role:'student'|'projector';invite:string;login:()=>Promise<void>;embedded?:boolean}){
 const student=role==='student';
 const [code,setCode]=useState(invite),[name,setName]=useState('');
 const [codeError,setCodeError]=useState('');
 const codeInput=useRef<HTMLInputElement>(null);
 function reportCode(message:string){setCodeError(message);codeInput.current?.focus();}
 return <div className={embedded?'entry-form-wrap':'join-stage'}><form className={embedded?'entry-form':'card student-join'} onSubmit={event=>{
  event.preventDefault();const form=new FormData(event.currentTarget);
  const entered=String(form.get('code')).trim();
  const digits=entered.normalize('NFKC').replace(/[\s-]/g,'');
  const submittedCode=/^\d{6}$/.test(digits)?digits:entered;
  if(submittedCode.length<6||submittedCode.length>128){
   reportCode('請輸入完整的加入碼。老師提供的數字碼共有 6 位。');return;
  }
  void run(async()=>{
   setCodeError('');
   try{
    if(student)await api('/join',{code:submittedCode,name:String(form.get('name')).trim()},'POST',role);
    else await joinProjection(submittedCode);
   }
   catch(error){
    const failure=error as Error&{code?:string};
    if(['INVALID_CODE','STUDENT_CODE_REQUIRED','PROJECTOR_CODE_REQUIRED'].includes(failure.code??'')){
     reportCode(failure.message+'。請向老師確認'+(student?'本組的加入碼。':'投影專用的加入碼。'));return;
    }
    throw error;
   }
   if(student)sessionStorage.setItem('quiz-student-name-'+studentTab(),String(form.get('name')).trim());
   await login();
  });
 }}>
  <h2>{student?'學生加入課堂':'投影加入課堂'}</h2>
  <label>{student?'組別加入碼':'投影加入碼'}<input ref={codeInput} className="join-code" name="code" value={code} onChange={e=>{setCode(e.target.value);setCodeError('');}} aria-invalid={!!codeError} aria-describedby={role+'-code-help'} placeholder="請輸入 6 位數加入碼" inputMode="numeric" required autoCapitalize="none" spellCheck={false}/></label>
  <p id={role+'-code-help'} className={codeError?'field-error':'field-hint'} role={codeError?'alert':undefined}>{codeError||(student?'向老師取得本組的 6 位數字，或直接開啟組別邀請連結。':'使用老師在備課頁產生的投影加入碼。')}</p>
  {student&&<label>你的名稱<input name="name" value={name} onChange={e=>setName(e.target.value)} placeholder="請輸入姓名或暱稱" required maxLength={80}/></label>}
  <button className="join-submit" disabled={busy||!code.trim()||(student&&!name.trim())}>{busy?'加入中…':'加入課堂'}</button>
 {!embedded&&<a className="back-link" href="/">返回身分選擇</a>}</form></div>;
}

export function ProjectorLink({code}:{code:string}){
 return <a className="room-nav" href={'/projector#'+new URLSearchParams({code})} target="_blank" rel="noopener noreferrer">開啟此場投影 <Icon name="external"/></a>;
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
