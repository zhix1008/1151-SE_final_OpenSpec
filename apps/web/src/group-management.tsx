import {useEffect,useState} from 'react';
import {api} from './api';
import {StudentInvite} from './entry';
import type {Actions} from './main';
import {GroupImport} from './group-import';

type Group={id:string;name:string;code:string|null;expires_at:string|null;members:{id:string;name:string}[]};
export function GroupManagement({session,title,version,busy,run,refresh}:Actions&{session:string;title:string;version:number;refresh:()=>Promise<void>}){
 const base='/sessions/'+session;
 const [groups,setGroups]=useState<Group[]>([]),[ready,setReady]=useState(false);
 const [shown,setShown]=useState<Record<string,boolean>>({}),[message,setMessage]=useState('');
 useEffect(()=>{
  const now=Date.now();
  const expiries=groups.filter(group=>shown[group.id]&&group.expires_at).map(group=>Date.parse(group.expires_at!));
  if(!expiries.length)return;
  const timer=setTimeout(()=>{
   setShown(current=>Object.fromEntries(groups.filter(group=>current[group.id]&&group.expires_at&&Date.parse(group.expires_at)>Date.now()).map(group=>[group.id,true])));
  },Math.max(0,Math.min(...expiries)-now)+1);
  return ()=>clearTimeout(timer);
 },[groups,shown]);
 useEffect(()=>{
  let active=true;
  void api(base+'/groups').then(rows=>{if(active){setGroups(rows);setReady(true);}}).catch(e=>{if(active)setMessage(e.message);});
  return ()=>{active=false;};
 },[base,version]);
 async function reload(){setGroups(await api(base+'/groups'));await refresh();}
 return <section aria-label="分組管理"><h2>分組管理</h2><p>{title}</p>
  <form className="card" onSubmit={e=>{
   e.preventDefault();const form=e.currentTarget,name=new FormData(form).get('name');
   void run(async()=>{const team=await api(base+'/teams',{name});form.reset();setShown(s=>({...s,[team.teamId]:true}));await reload();setMessage('已新增「'+name+'」');});
  }}><label>組別名稱<input name="name" required maxLength={80}/></label><button disabled={busy}>新增組別</button></form>
  <GroupImport session={session} busy={busy} run={run} onImported={reload}/>
  {message&&<p role="status">{message}</p>}
  {!ready?<p>載入分組中…</p>:!groups.length?<p>尚未建立組別。</p>:<div className="grid two">{groups.map(group=>{
   const expanded=Boolean(shown[group.id]&&group.code&&group.expires_at&&Date.parse(group.expires_at)>Date.now());
   return <article className="card" key={group.id}>
   <h3>{group.name}</h3><p>{group.members.length} 位學生</p>
   <button type="button" className="secondary" aria-expanded={expanded} disabled={!expanded&&busy} onClick={()=>{
    if(expanded){setShown(s=>({...s,[group.id]:false}));return;}
    void run(async()=>{await api(base+'/teams/'+group.id+'/code',{reuse:true});await reload();setShown(s=>({...s,[group.id]:true}));});
   }}>{expanded?'收起加入碼':'顯示加入碼'}</button>
   {expanded&&group.code&&<div className="notice"><strong>{group.name} 加入碼</strong><code>{group.code}</code><StudentInvite code={group.code}/>
    <small>有效至 {new Date(group.expires_at!).toLocaleString('zh-TW')}</small></div>}
   <ul className="roster">{group.members.map(student=><li className="flex items-center justify-between gap-3" key={student.id}><strong title={student.name}>{student.name}</strong><div className="roster-actions">
    {groups.length>1&&<label>移動至<select aria-label={'移動 '+student.name+' 至'} value={group.id} disabled={busy} onChange={e=>{
     const teamId=e.target.value;void run(async()=>{await api(base+'/members/'+student.id,{teamId},'PATCH');await reload();setMessage('已將 '+student.name+' 移至「'+groups.find(g=>g.id===teamId)?.name+'」');});
    }}>{groups.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}</select></label>}
    <button type="button" className="secondary" disabled={busy} onClick={()=>{
     if(confirm('移除學生「'+student.name+'」？學生將退出教室，既有作答會保留。'))void run(async()=>{
      await api(base+'/members/'+student.id,{},'DELETE');await reload();setMessage('已移除學生「'+student.name+'」');
     });
    }}>移除學生</button>
   </div></li>)}</ul>
   <button className="secondary" disabled={busy} onClick={()=>{
    if(confirm('刪除「'+group.name+'」？組碼將失效，組員需要重新加入其他組別；既有作答會保留。'))void run(async()=>{
     await api(base+'/teams/'+group.id,{},'DELETE');await reload();setMessage('已刪除「'+group.name+'」');
    });
   }}>刪除組別</button>
  </article>;})}</div>}
 </section>;
}
