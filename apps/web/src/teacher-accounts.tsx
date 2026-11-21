import { useEffect, useState } from 'react';
import { api } from './api';
import { Icon } from './ui';
import type { Actions } from './main';

export type TeacherAccount={id:string;username:string;is_admin:boolean};
type Props=Actions&{account:TeacherAccount;onUpdate:(account:TeacherAccount)=>void};

export function TeacherAccounts({account,onUpdate,busy,run}:Props){
 const [others,setOthers]=useState<TeacherAccount[]>([]);
 const [selectedId,setSelectedId]=useState('');
 const [message,setMessage]=useState('');
 const selected=others.find(item=>item.id===selectedId);
 async function listAccounts(){
  const rows:TeacherAccount[]=await api('/teacher/accounts');
  setOthers(rows.filter(item=>item.id!==account.id));
 }
 useEffect(()=>{if(account.is_admin)void run(listAccounts);},[account.id,account.is_admin]);

 function saveAccount(form:HTMLFormElement,mode:'self'|'add'|'edit'){
  setMessage('');
  const data=new FormData(form);
  const username=String(data.get('username')).trim(),password=String(data.get('password')??'');
  void run(async()=>{
   if(mode==='add'){
    await api('/teacher/accounts',{username,password});
   }else{
    const id=mode==='self'?account.id:selectedId;
    const updated=await api('/teacher/accounts/'+id,{username,password:password||undefined,currentPassword:data.get('currentPassword')??undefined},'PATCH');
    if(mode==='self')onUpdate(updated);
   }
   form.reset();
   if(account.is_admin)await listAccounts();
   setMessage(mode==='add'?'已新增老師帳號「'+username+'」':'已更新帳號「'+username+'」');
  });
 }
 return <section className="league-accounts" aria-label="帳號設定">
  {message&&<p role="status" className="notice">{message}</p>}
  <div className="account-sheet">
   <header className="account-identity">
    <span className="account-monogram" aria-hidden="true">{Array.from(account.username)[0]?.toUpperCase()}</span>
    <div className="account-name"><h2>我的帳號</h2><p><strong>{account.username}</strong><span>{account.is_admin?'管理員':'一般老師'}</span></p></div>
    {account.is_admin && <a className="room-nav account-create-link" href="#new-teacher-username"><Icon name="plus"/>新增老師帳號</a>}
   </header>
   <form className="account-editor" key={account.username} aria-labelledby="account-login-title" onSubmit={e=>{e.preventDefault();saveAccount(e.currentTarget,'self');}}>
    <div className="account-fields-title"><Icon name="lock"/><h3 id="account-login-title">登入資料</h3></div>
    <label>帳號名稱<input name="username" defaultValue={account.username} autoComplete="username" required maxLength={64} pattern="\S+"/></label>
    <div className="account-passwords">
     <div><label>目前密碼<input type="password" name="currentPassword" autoComplete="current-password" required aria-describedby="current-password-hint"/></label><small id="current-password-hint">儲存變更前，請輸入目前密碼。</small></div>
     <div><label>新密碼（選填）<input type="password" name="password" autoComplete="new-password" minLength={8} maxLength={1024} aria-describedby="new-password-hint"/></label><small id="new-password-hint">至少 8 個字元。留白即可沿用原密碼。</small></div>
    </div>
    <div className="account-actions"><button disabled={busy}>儲存我的帳號</button></div>
   </form>
  </div>
  {!account.is_admin && <p className="account-permissions"><Icon name="group"/>如需新增老師帳號，請聯絡本系統的管理員。</p>}
   {account.is_admin&&<div className="account-management">
    <form className="card" onSubmit={e=>{e.preventDefault();saveAccount(e.currentTarget,'add');}}>
     <h3>新增老師帳號</h3><p className="subtitle">建立後，老師可用新帳號與初始密碼登入教師端。</p>
     <label>新老師帳號<input id="new-teacher-username" name="username" autoComplete="off" required maxLength={64} pattern="\S+"/></label>
     <label>初始密碼<input type="password" name="password" autoComplete="new-password" required minLength={8} maxLength={1024} placeholder="至少 8 個字元"/></label>
     <button disabled={busy}>新增老師帳號</button>
    </form>
    {others.length>0&&<div className="card"><h3>管理其他老師</h3>
     <label>選擇老師<select value={selectedId} onChange={e=>{setSelectedId(e.target.value);setMessage('');}}>
      <option value="">請選擇老師帳號</option>{others.map(item=><option key={item.id} value={item.id}>{item.username}</option>)}
     </select></label>
     {selected&&<form key={selected.id+selected.username} onSubmit={e=>{e.preventDefault();saveAccount(e.currentTarget,'edit');}}>
      <label>老師帳號名稱<input name="username" defaultValue={selected.username} autoComplete="off" required maxLength={64} pattern="\S+"/></label>
      <label>重設密碼（留白保留原密碼）<input name="password" type="password" autoComplete="new-password" minLength={8} maxLength={1024} placeholder="至少 8 個字元"/></label>
      <button disabled={busy}>儲存老師帳號</button>
     </form>}
    </div>}
   </div>}
 </section>;
}
