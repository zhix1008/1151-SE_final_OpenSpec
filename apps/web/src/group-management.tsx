import {useEffect,useState} from 'react';
import {api} from './api';
import {StudentInvite} from './entry';
import {Icon} from './ui';
import type {Actions} from './main';
import {GroupImport} from './group-import';

type Group={id:string;name:string;code:string|null;expires_at:string|null;members:{id:string;name:string}[]};
export function GroupManagement({session,title,version,busy,run,refresh}:Actions&{session:string;title:string;version:number;refresh:()=>Promise<void>}){
 const base='/sessions/'+session;
 const [groups,setGroups]=useState<Group[]>([]),[ready,setReady]=useState(false);
 const [copied,setCopied]=useState(''),[copyFallback,setCopyFallback]=useState('');
 const [hiddenCodes,setHiddenCodes]=useState<Record<string,string>>({}),[message,setMessage]=useState('');
 const [clock,setClock]=useState(Date.now);
 useEffect(()=>{
  const expiries=groups.map(group=>Date.parse(group.expires_at??'')).filter(expiry=>expiry>clock);
  if(!expiries.length)return;
  const timer=setTimeout(()=>setClock(Date.now()),Math.max(0,Math.min(...expiries)-Date.now())+1);
  return ()=>clearTimeout(timer);
 },[groups,clock]);
 useEffect(()=>{
  let active=true;
  void api(base+'/groups').then(rows=>{if(active){setGroups(rows);setReady(true);}}).catch(e=>{if(active)setMessage(e.message);});
  return ()=>{active=false;};
 },[base,version]);
 async function reload(){setGroups(await api(base+'/groups'));await refresh();}
 return <section className="league-groups" aria-label="分組管理"><div className="workspace-heading"><h2>分組管理</h2><p className="subtitle">{title}</p></div>
  <form className="card group-create" onSubmit={e=>{
   e.preventDefault();const form=e.currentTarget,name=new FormData(form).get('name');
   void run(async()=>{await api(base+'/teams',{name});form.reset();await reload();setMessage('已新增「'+name+'」');});
  }}><label>組別名稱<input name="name" required maxLength={80}/></label><button disabled={busy}>新增組別</button></form>
  <GroupImport session={session} busy={busy} run={run} onImported={reload}/>
  {message&&<p role="status">{message}</p>}
  {!ready?<p>載入分組中…</p>:!groups.length?<p>尚未建立組別。</p>:<div className="grid two">{[...groups].sort((a,b)=>a.name.localeCompare(b.name,'zh-TW',{numeric:true})||a.id.localeCompare(b.id)).map(group=>{
   const valid=Boolean(group.code&&group.expires_at&&Date.parse(group.expires_at)>Date.now());
   const expanded=valid&&hiddenCodes[group.id]!==group.code;
   return <article className="card roster-card" key={group.id}>
   <div className="group-heading"><div><div className="group-title-row"><h3>{group.name}</h3>{expanded&&group.code&&<div className="group-code"><span>加入碼：<code>{group.code}</code></span>
    <button type="button" className="secondary icon-button" aria-label={'複製 '+group.name+' 加入碼'} title="複製加入碼" onClick={async()=>{
     try{await navigator.clipboard.writeText(group.code!);setCopied(group.id);setCopyFallback('');}
     catch{setCopyFallback(group.id);}
    }}><Icon name="copy"/></button>{copied===group.id&&<small role="status">已複製</small>}
    {copyFallback===group.id&&<label>手動複製加入碼<input readOnly value={group.code} onFocus={e=>e.currentTarget.select()}/></label>}</div>}</div><p>{group.members.length} 位學生</p></div>
   <button type="button" className="danger icon-button" aria-label="刪除組別" title={'刪除「'+group.name+'」'} disabled={busy} onClick={()=>{
    if(confirm('刪除「'+group.name+'」？組碼將失效，組員需要重新加入其他組別；既有作答會保留。'))void run(async()=>{
     await api(base+'/teams/'+group.id,{},'DELETE');await reload();setMessage('已刪除「'+group.name+'」');
    });
   }}><Icon name="trash"/></button></div>
   {valid&&group.code&&<button className="secondary" aria-expanded={expanded} onClick={()=>{setHiddenCodes(current=>({...current,[group.id]:expanded?group.code!:''}));setCopied('');setCopyFallback('');}}>{expanded?'收起加入碼':'顯示加入碼'}</button>}
   {expanded&&group.code&&<div className="group-code group-code-tools">
    <StudentInvite code={group.code}/><button type="button" className="secondary" disabled={busy} onClick={()=>void run(async()=>{await api(base+'/codes/revoke',{code:group.code});setCopied('');await reload();})}>撤銷此加入碼</button><small>有效至 {new Date(group.expires_at!).toLocaleString('zh-TW')}</small>
   </div>}
   {!valid&&<button type="button" className="secondary" disabled={busy} onClick={()=>void run(async()=>{
    await api(base+'/teams/'+group.id+'/code',{reuse:true});await reload();
   })}>產生加入碼</button>}
   <ul className="roster">{group.members.map(student=><li className="flex items-center justify-between gap-3" key={student.id}><strong title={student.name}>{student.name}</strong><div className="roster-actions">
    {groups.length>1&&<label><span className="sr-only">移動至</span><select aria-label={'移動 '+student.name+' 至'} value="" disabled={busy} onChange={e=>{
     const teamId=e.target.value;void run(async()=>{await api(base+'/members/'+student.id,{teamId},'PATCH');await reload();setMessage('已將 '+student.name+' 移至「'+groups.find(g=>g.id===teamId)?.name+'」');});
    }}><option value="" disabled>移動至...</option>{groups.filter(g=>g.id!==group.id).map(g=><option key={g.id} value={g.id}>{g.name}</option>)}</select></label>}
    <button type="button" className="danger roster-remove" disabled={busy} onClick={()=>{
     if(confirm('移除學生「'+student.name+'」？學生將退出教室，既有作答會保留。'))void run(async()=>{
      await api(base+'/members/'+student.id,{},'DELETE');await reload();setMessage('已移除學生「'+student.name+'」');
     });
    }}>移除學生</button>
   </div></li>)}</ul>
  </article>;})}</div>}
 </section>;
}
