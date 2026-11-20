import { useEffect, useState } from 'react';
import { api } from './api';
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
 return <section>
  <h2>帳號設定</h2>
  {message&&<p role="status" className="notice">{message}</p>}
  <div className="grid two">
   <form className="card" key={account.username} onSubmit={e=>{e.preventDefault();saveAccount(e.currentTarget,'self');}}>
    <h3>我的帳號</h3><p className="subtitle">更新帳號名稱，或變更您目前的登入密碼。</p>
    <label>帳號名稱<input name="username" defaultValue={account.username} autoComplete="username" required maxLength={64} pattern="\S+"/></label>
    <label>目前密碼<input type="password" name="currentPassword" autoComplete="current-password" required/></label>
    <label>新密碼（留白保留原密碼）<input type="password" name="password" autoComplete="new-password" minLength={8} maxLength={1024} placeholder="至少 8 個字元"/></label>
    <button disabled={busy}>儲存我的帳號</button>
   </form>
   {account.is_admin&&<div>
    <form className="card" onSubmit={e=>{e.preventDefault();saveAccount(e.currentTarget,'add');}}>
     <h3>新增老師</h3><p className="subtitle">建立其他教師的後台管理帳號。</p>
     <label>新老師帳號<input name="username" autoComplete="off" required maxLength={64} pattern="\S+"/></label>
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
  </div>
 </section>;
}
