import { useEffect, useState } from 'react';
import { api } from './api';
import type { Actions } from './main';

type DriveFile = { id: string; name: string };
type Worksheet = { sheetId: number; title: string };
type Permissions = { read: boolean; browse: boolean };

function DriveFiles({busy, choose}: {busy:boolean; choose:(file:DriveFile)=>void}) {
 const [input,setInput]=useState('');
 const [search,setSearch]=useState<{query:string; pageToken?:string}>({query:''});
 const [files,setFiles]=useState<DriveFile[]>([]);
 const [next,setNext]=useState<string>();
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState('');

 useEffect(()=>{
  let active=true;
  setLoading(true);setError('');
  if(!search.pageToken){setFiles([]);setNext(undefined);}
  api('/google/spreadsheets',search).then(page=>{
   if(!active)return;
   setFiles(previous=>search.pageToken?[...previous,...page.files]:page.files);
   setNext(page.nextPageToken);
  }).catch(e=>{if(active)setError(e.message);})
   .finally(()=>{if(active)setLoading(false);});
  return ()=>{active=false;};
 },[search]);

 return <fieldset className="prep-drive-picker"><legend>從 Google Drive 選擇學習單</legend>
  <form className="prep-drive-input" onSubmit={e=>{e.preventDefault();setSearch({query:input.trim()});}}>
   <label>搜尋試算表名稱<input value={input} maxLength={200} onChange={e=>setInput(e.target.value)}/></label>
   <button className="secondary" disabled={busy}>搜尋</button>
  </form>
  {files.length>0&&<ul className="drive-files">{files.map(file=><li key={file.id}>
   <button className="secondary" disabled={busy} onClick={()=>choose(file)}>{file.name}</button>
  </li>)}</ul>}
  {loading&&<p role="status">正在讀取 Google Drive…</p>}
  {error&&<><p role="alert">{error}</p><button className="secondary" onClick={()=>setSearch({...search})}>重試讀取清單</button></>}
  {!loading&&!error&&!files.length&&!next&&<p>找不到 Google 試算表。請確認 Google 帳號或搜尋名稱；若檔案是 Excel，可用上方「選擇學習單」匯入 XLSX。</p>}
  {next&&!error&&<button className="secondary" disabled={busy||loading} onClick={()=>setSearch({...search,pageToken:next})}>載入更多試算表</button>}
 </fieldset>;
}

function spreadsheetId(input:string){
 const value=input.trim();
 return value.match(/^[\w-]{10,200}$/)?.[0] ??
  value.match(/^https:\/\/docs\.google\.com\/spreadsheets\/(?:u\/\d+\/)?d\/([\w-]{10,200})(?:[/?#]|$)/)?.[1];
}

export function GoogleImport({busy,run,googleReturn,onImported}:Actions&{googleReturn:string|null;onImported:()=>Promise<void>}) {
 const [open,setOpen]=useState(googleReturn==='import'||googleReturn==='import-denied');
 const [permissions,setPermissions]=useState<Permissions|null>(null);
 const [permissionError,setPermissionError]=useState('');
 const [manual,setManual]=useState('');
 const [file,setFile]=useState<DriveFile|null>(null);
 const [sheets,setSheets]=useState<Worksheet[]>([]);
 const [included,setIncluded]=useState<number[]>([]);
 const [ranges,setRanges]=useState<Record<number,string>>({});

 useEffect(()=>{
  if(!open)return;
  let active=true;
  setPermissions(null);setPermissionError('');
  api('/google/permissions').then(value=>{if(active)setPermissions(value);})
   .catch(e=>{if(active)setPermissionError(e.message);});
  return ()=>{active=false;};
 },[open]);

 function resetFile(){setFile(null);setSheets([]);setIncluded([]);setRanges({});}
 async function selectFile(chosen:DriveFile) {
  const result=await api('/google/worksheets',{spreadsheetId:chosen.id});
  setFile(chosen);setSheets(result.sheets);setIncluded(result.sheets.map((s:Worksheet)=>s.sheetId));setRanges({});setManual('');
 }
 const selections=sheets.filter(sheet=>included.includes(sheet.sheetId)).map(({sheetId,title})=>({sheetId,title,range:ranges[sheetId]?.trim()||undefined}));
 const canBrowse=permissions?.read&&permissions.browse;
 return <details className="prep-cloud-import" open={open} onToggle={e=>setOpen(e.currentTarget.open)}>
  <summary>從 Google Sheets 匯入</summary>
  {googleReturn==='import-denied'&&<p role="status">這次 Google 授權未完成，可以重新授權。</p>}
  {permissionError&&<p role="alert">{permissionError}</p>}
  {permissions?.read&&!permissions.browse&&<p>已可讀取試算表。要從 Drive 選擇學習單，請再次授權並允許查看檔案資訊。</p>}
  {permissions?.browse&&!permissions.read&&<p>請再次授權並允許讀取 Google 試算表內容。</p>}
  <button disabled={busy} onClick={()=>void run(async()=>{
   const result=await api('/google/authorize',{purpose:'import'});window.location.assign(result.url);
  })}>{canBrowse?'重新授權 Google':'授權 Google'}</button>
  {open&&canBrowse&&!file&&<DriveFiles busy={busy} choose={chosen=>void run(()=>selectFile(chosen))}/>}
  <form className="prep-drive-input" onSubmit={e=>{e.preventDefault();void run(async()=>{
   const id=spreadsheetId(manual);
   if(!id)throw new Error('請貼上 Google 試算表連結或有效的試算表 ID');
   await selectFile({id,name:id});
  });}}>
   <label>試算表連結或 ID<input value={manual} onChange={e=>setManual(e.target.value)}/></label>
   <button className="secondary" disabled={busy||!manual.trim()}>讀取工作表</button>
  </form>
  {file&&<fieldset><legend>已選取 {file.name}</legend>
   {canBrowse&&<button className="secondary" disabled={busy} onClick={resetFile}>重新選擇學習單</button>}
   {sheets.map(({sheetId,title})=><div key={sheetId}>
    <label className="check"><input type="checkbox" checked={included.includes(sheetId)} onChange={e=>setIncluded(e.target.checked?[...included,sheetId]:included.filter(id=>id!==sheetId))}/>{title}</label>
    <label>{title} 的範圍（留白匯入全部題目）
     <input disabled={!included.includes(sheetId)} placeholder="例如 A4:H15" value={ranges[sheetId]??''} onChange={e=>setRanges({...ranges,[sheetId]:e.target.value.toUpperCase()})}/>
    </label>
   </div>)}
   <button disabled={busy||!selections.length} onClick={()=>void run(async()=>{
    await api('/google/import',{spreadsheetId:file.id,selections});
    await onImported();
   })}>匯入選定工作表</button>
  </fieldset>}
  {(permissions?.read||permissions?.browse)&&<button className="secondary" disabled={busy} onClick={()=>void run(async()=>{
   await api('/google/revoke',{});setPermissions({read:false,browse:false});resetFile();setManual('');
  })}>撤銷 Google 授權</button>}
 </details>;
}
