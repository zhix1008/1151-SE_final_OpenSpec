import {useEffect,useState} from 'react';
import {api} from './api';
import type {Actions} from './main';

export function GoogleExport({run,busy}:Actions){
 const [preview,setPreview]=useState<{previewId:string;spreadsheetId:string;targets:string[]}|null>(null);
 const [file,setFile]=useState('');
 const [permissions,setPermissions]=useState<{read:boolean;write:boolean;create:boolean}|null>(null);
 const [unavailable,setUnavailable]=useState(false);
 useEffect(()=>{
  let active=true;
  api('/google/permissions').then(value=>{if(active)setPermissions(value);})
   .catch(()=>{if(active)setUnavailable(true);});
  return ()=>{active=false;};
 },[]);
 const canCopy=Boolean(permissions?.write&&permissions.create);
 async function submit(mode:'copy'|'preview'|'overwrite'){
  const response=await api('/google/export',{mode,requestId:crypto.randomUUID(),previewId:preview?.previewId});
  if(mode==='preview')setPreview(response);
  else {setFile(response.spreadsheetId);setPreview(null);}
 }
 return <section className="league-cloud-export"><h4>Google 試算表</h4>
 <p aria-live="polite">{!permissions?(unavailable?'無法確認 Google 權限，請重新整理':'正在確認 Google 權限…'):canCopy?'Google 權限：可寫入並建立副本':permissions.read?'Google 權限：可讀取，尚未取得完整匯出權限':'Google 權限：尚未取得讀取及匯出權限'}</p>
 {permissions&&!canCopy&&<p>點「授權寫入 Google」，在 Google 同意頁允許編輯試算表與建立雲端硬碟檔案。</p>}
 <div className="toolbar">
  <button className="secondary" disabled={busy} onClick={()=>void run(async()=>{const result=await api('/google/authorize',{purpose:'export'});window.location.assign(result.url);})}>授權寫入 Google</button>
  <button disabled={busy||!canCopy} onClick={()=>void run(()=>submit('copy'))}>建立或查詢完成版副本</button>
  <button className="secondary" disabled={busy} onClick={()=>void run(()=>submit('preview'))}>預覽原檔覆寫範圍</button>
  <button className="danger" disabled={busy} onClick={()=>void run(async()=>{await api('/google/revoke',{});setPermissions({read:false,write:false,create:false});setPreview(null);})}>撤銷 Google 授權</button>
 </div>{preview&&<aside className="notice"><p>原試算表 {preview.spreadsheetId}</p><p>{preview.targets.join('、')||'沒有已定案的位置'}</p>
 <button className="danger" disabled={busy} onClick={()=>void run(()=>submit('overwrite'))}>確認覆寫上述位置／核對寫入結果</button>
 <button className="secondary" disabled={busy} onClick={()=>setPreview(null)}>取消</button></aside>}
 {file&&<a href={'https://docs.google.com/spreadsheets/d/'+encodeURIComponent(file)+'/edit'} target="_blank" rel="noreferrer">開啟匯出的試算表</a>}</section>;
}
