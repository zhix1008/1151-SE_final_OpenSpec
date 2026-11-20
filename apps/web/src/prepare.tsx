import React,{useState,useEffect} from 'react';
import { api } from './api';
import { GoogleImport } from './google-import';
import { StudentInvite } from './entry';
import {GroupImport} from './group-import';
import type { Actions } from './main';
import { orderedQuestions,renumberQuestions } from './preparation-input';
export function Preparation({who,state,busy,run,refresh,googleReturn,openGroups}:Actions&{openGroups:()=>void;who:any;state:any;refresh:()=>Promise<void>;googleReturn:string|null}){
 const [doc,setDoc]=useState<any>(null),[questions,setQuestions]=useState<any[]>([]),[codes,setCodes]=useState<{name:string;code:string;teamId?:string;collapsed?:boolean}[]>([]);
 const base='/sessions/'+who.session_id;
 const [xlsx,setXlsx]=useState<File|null>(null),[tabs,setTabs]=useState<string[]>([]),[ranges,setRanges]=useState<Record<string,string>>({}),[included,setIncluded]=useState<string[]>([]);
 const [saveError,setSaveError]=useState(''),[saved,setSaved]=useState(''),[cooldown,setCooldown]=useState(state.cooldownSeconds??5);
 function dirty(){setSaveError('');setSaved('');setDoc((d:any)=>d?{...d,confirmed:false}:d);}
 async function upload(file:File){
  const data=new FormData();data.set('file',file);
  if(file.name.toLowerCase().endsWith('.xlsx')){
   const result=await api(base+'/imports/worksheets',data);setXlsx(file);setTabs(result.sheets);setIncluded(result.sheets);setRanges({});return;
  }
  setXlsx(null);await api(base+'/imports',data);await reload();await refresh();
 }
 async function importSelected(){
  if(!xlsx)return;
  const data=new FormData();data.set('file',xlsx);data.set('sheets',JSON.stringify(included));data.set('ranges',JSON.stringify(Object.fromEntries(Object.entries(ranges).filter(([sheet,r])=>included.includes(sheet)&&r))));
  await api(base+'/imports',data);setXlsx(null);await reload();await refresh();
 }
 async function reload(){const data=await api(base+'/imports');setDoc(data.documents[0]??null);setSaveError('');setSaved('');setQuestions(renumberQuestions(data.questions.map((q:any)=>({...q,groupKey:String(q.group_ordinal),primary:q.primary_answer??'',accepted:(q.accepted??[]).join('\n'),caseSensitive:q.case_sensitive??false}))));}
 useEffect(()=>{void run(reload);},[]);
 function update(index:number,patch:any){setQuestions(q=>renumberQuestions(q.map((value,i)=>i===index?{...value,...patch}:value)));dirty();}
 async function save(confirm:boolean){
  setSaveError('');setSaved('');
  try{
   const ordered=orderedQuestions(questions,doc);
   const result=await api(base+'/mapping',{documentId:doc.id,questions:ordered,keys:ordered.map(q=>({questionId:q.id,primaryAnswer:q.primary?.trim()||null,accepted:(q.accepted??'').split('\n').map((s:string)=>s.trim()).filter(Boolean),caseSensitive:q.caseSensitive??false})),cooldownSeconds:cooldown,confirm},'PUT');
   await reload();setDoc((d:any)=>({...d,confirmed:result.confirmed}));setSaved(confirm?'設定已儲存，預覽已確認。':'設定已儲存；確認預覽後即可啟用活動。');await refresh();
  }catch(e){setSaveError((e as Error).message);}
 }
 return <><section className="grid two"><div className="card"><h3>1 · 匯入學習單</h3><p>TXT、Markdown 或 XLSX，最多 10 MiB、200 個填空。</p><label>選擇學習單<input type="file" accept=".txt,.md,.xlsx" disabled={busy} onChange={e=>{const file=e.target.files?.[0];if(file)void run(()=>upload(file));}}/></label>
 {xlsx&&<fieldset><legend>選擇工作表與範圍</legend>{tabs.map(name=><div key={name}><label className="check"><input type="checkbox" checked={included.includes(name)} onChange={e=>setIncluded(e.target.checked?[...included,name]:included.filter(n=>n!==name))}/>{name}</label><label>{name} 的範圍（留空使用整張）<input value={ranges[name]??''} placeholder="A1:H20" onChange={e=>setRanges({...ranges,[name]:e.target.value.toUpperCase()})}/></label></div>)}<button disabled={busy||!included.length} onClick={()=>void run(importSelected)}>匯入選定工作表</button></fieldset>}
 <GoogleImport busy={busy} run={run} googleReturn={googleReturn} onImported={async()=>{await reload();await refresh();}}/>
 </div><div className="card"><h3>2 · 建立組別</h3><button className="secondary" onClick={openGroups}>開啟分組管理</button><form onSubmit={e=>{e.preventDefault();const form=e.currentTarget,name=String(new FormData(form).get('name'));void run(async()=>{const value=await api(base+'/teams',{name});setCodes(c=>[...c,{name,code:value.code,teamId:value.teamId}]);form.reset();await refresh();});}}><label>組別名稱<input name="name" required maxLength={80}/></label><button disabled={busy}>新增組別</button></form><GroupImport session={who.session_id} busy={busy} run={run} onImported={refresh}/>{!state.teams.length&&<p>尚未建立組別</p>}
 <button className="secondary" disabled={busy} onClick={()=>void run(async()=>{const value=await api(base+'/projector',{});setCodes(c=>[...c,{name:'投影',code:value.code}]);})}>產生投影加入碼</button>
 {[...[...state.teams].sort((a,b)=>a.name.localeCompare(b.name,'zh-TW',{numeric:true})||a.id.localeCompare(b.id)).map(team=>codes.find(c=>c.teamId===team.id)??{name:team.name,teamId:team.id,code:'',collapsed:true}),...codes.filter(c=>!c.teamId)].map(c=><div className="notice" key={c.teamId??c.code}>
 <strong>{c.name} 加入碼</strong>
  <button type="button" className="secondary" aria-expanded={!c.collapsed} disabled={busy} onClick={()=>{
   if(!c.code){void run(async()=>{const {code}=await api(base+'/teams/'+c.teamId+'/code',{reuse:true});setCodes(current=>[...current,{name:c.name,teamId:c.teamId,code}]);});return;}
   setCodes(current=>current.map(item=>item.code===c.code?{...item,collapsed:!item.collapsed}:item));
  }}>{c.collapsed?'顯示加入碼':'收起加入碼'}</button>
  {!c.collapsed&&<><code>{c.code}</code>{c.teamId&&<StudentInvite code={c.code}/>}
   <button className="secondary" disabled={busy} onClick={()=>void run(async()=>{await api(base+'/codes/revoke',{code:c.code});setCodes(v=>v.filter(x=>x.code!==c.code));})}>撤銷此加入碼</button>
  </>}
 </div>)}</div></section>
 {doc&&<section className="card"><h3>3 · 確認題組與答案位置</h3><p>{doc.name} · {questions.length} 小題 · {doc.confirmed?'已確認':'尚未確認'}</p><p id="numbering-help">同題組填相同數字，必須連續。各題組的小題自動從 1 編號，刪除後重新連號。公式位置不可回填；沒有標準答案的格子由老師核對。</p>{questions.map((q,index)=><div className="question-edit" key={q.id}>
 <button type="button" className="secondary" disabled={busy} aria-label={'移除第 '+(index+1)+' 筆題目'} onClick={()=>{setQuestions(v=>renumberQuestions(v.filter(item=>item.id!==q.id)));dirty();}}>移除此填空</button>
 <label htmlFor={"question-text-"+q.id}>第 {index+1} 筆題目</label>
 <textarea id={"question-text-"+q.id} className="prompt-editor" maxLength={5000} rows={2} value={q.prompt} placeholder="輸入這一小題的題目文字" onChange={e=>update(index,{prompt:e.target.value})}/>
 <div className="grid three"><label>題組<input value={q.groupKey} onChange={e=>update(index,{groupKey:e.target.value})}/></label><label>小題標號<input value={q.label} readOnly aria-describedby="numbering-help"/></label><label>主要標準答案（可留空）<input value={q.primary??''} onChange={e=>update(index,{primary:e.target.value})}/></label></div><details open={q.manual||undefined}><summary>回填位置與可接受寫法</summary><p>請指定原學習單的答案位置；儲存時會依原稿位置排序，不會自動修改學習單內容。</p><LocatorEditor locator={q.locator} update={locator=>update(index,{locator})}/><label>其他可接受寫法（每行一個）<textarea value={q.accepted??''} onChange={e=>update(index,{accepted:e.target.value})}/></label><label className="check"><input type="checkbox" checked={q.caseSensitive??false} onChange={e=>update(index,{caseSensitive:e.target.checked})}/>區分英文大小寫</label></details></div>)}
 <button type="button" className="secondary" disabled={busy||questions.length>=200} onClick={()=>{
  const next=(field:string)=>String(Math.max(0,...questions.map(q=>Number(q[field])||0))+1);
  setQuestions(v=>renumberQuestions([...v,{id:crypto.randomUUID(),groupKey:next('groupKey'),label:next('label'),prompt:'',primary:'',accepted:'',manual:true,locator:['txt','md'].includes(doc.format)?{kind:'text',start:undefined,end:undefined}:{kind:'cell',sheet:doc.source?.sheets?.[0]??doc.source?.selections?.[0]?.title??'',address:''}}]));dirty();
 }}>手動新增填空</button>
 <form onSubmit={e=>{e.preventDefault();const confirm=(e.nativeEvent as SubmitEvent).submitter?.getAttribute('value')!=='draft';void run(()=>save(confirm));}}><label>得標組下一題冷卻秒數<input name="cooldown" type="number" required min={5} max={10} value={cooldown} onChange={e=>{setCooldown(Number(e.target.value));dirty();}}/></label>
 {saveError&&<p className="error" role="alert">{saveError}</p>}<p aria-live="polite">{saved}</p>
 <button type="submit" value="draft" className="secondary" disabled={busy}>儲存設定</button><button type="submit" value="confirm" disabled={busy||!questions.length}>儲存設定並確認預覽</button></form><button disabled={busy||!doc.confirmed} onClick={()=>void run(async()=>{await api(base+'/activate',{});await refresh();})}>啟用活動，進入控制台</button></section>}</>;
}
function LocatorEditor({locator,update}:{locator:any;update:(v:any)=>void}){
 const partial=locator.partial??(locator.start!==undefined||locator.end!==undefined);
 return <div className="grid two">{locator.kind==='cell'&&<>
  <label>工作表<input value={locator.sheet} onChange={e=>update({...locator,sheet:e.target.value})}/></label>
  <label>儲存格（合併區左上角）<input value={locator.address} onChange={e=>update({...locator,address:e.target.value.trim().toUpperCase()})}/></label>
  <label>題目儲存格（可留空自動辨識）<input value={locator.promptAddress??''} placeholder="例如 C5" onChange={e=>update({...locator,promptAddress:e.target.value.trim().toUpperCase()||undefined})}/></label>
  <p>匯出時，題目寫入同工作表指定的儲存格；留白則依「題目／作答」表頭辨識。無表頭時請自行指定。</p>
  <label className="check"><input type="checkbox" checked={partial} onChange={e=>update(e.target.checked?{...locator,partial:true,start:undefined,end:undefined}:{...locator,partial:false,start:undefined,end:undefined})}/>只替換格內一段文字</label>
 </>}{(locator.kind==='text'||partial)&&<>
  <label>起始位置（從 0 起算）<input type="number" min={0} value={locator.start??''} onChange={e=>update({...locator,partial:true,start:e.target.value===''?undefined:Number(e.target.value)})}/></label>
  <label>結束位置（不含）<input type="number" min={1} value={locator.end??''} onChange={e=>update({...locator,partial:true,end:e.target.value===''?undefined:Number(e.target.value)})}/></label>
 </>}</div>;
}
