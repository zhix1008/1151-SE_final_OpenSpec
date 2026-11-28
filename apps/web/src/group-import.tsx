import {useState} from 'react';
import {api} from './api';
import {teacherDownload} from './teacher-window';
import type {Actions} from './main';
type Preview={previewHash:string;newTeams:number;newStudents:number;skippedStudents:number;groups:{name:string;teamId:string|null;students:{name:string;exists:boolean}[]}[]};
export function GroupImport({session,busy,run,onImported}:Actions&{session:string;onImported:()=>Promise<void>}){
 const [file,setFile]=useState<File|null>(null),[preview,setPreview]=useState<Preview|null>(null),[error,setError]=useState(''),[message,setMessage]=useState('');
 const base='/sessions/'+session+'/teams';
 async function upload(selected:File,mode:'preview'|'commit'){
  setError('');setMessage('');
  try{
   const data=new FormData();data.set('file',selected);data.set('mode',mode);
   if(mode==='commit'&&preview)data.set('previewHash',preview.previewHash);
   const result=await api(base+'/imports',data);
   if(mode==='preview')setPreview(result);
   else {setPreview(null);setFile(null);await onImported();setMessage(`匯入完成：新增 ${result.newTeams} 組、${result.newStudents} 位學生，略過 ${result.skippedStudents} 筆重複學生。`);}
  }catch(e){setPreview(null);setError((e as Error).message);}
 }
 return <details className="group-import"><summary>Excel 批次匯入分組</summary>
  <p>每位學生一列，同組使用相同組名。只新增名單，不會移動或刪除既有學生；同組同名學生會略過。同名學生請在姓名加上座號。</p>
  <a className="room-nav" href={teacherDownload(base+'/template')}>下載分組 Excel 範本</a>
  <table><caption>範例格式</caption><thead><tr><th scope="col">組別名稱</th><th scope="col">學生姓名</th></tr></thead><tbody><tr><td>第一組</td><td>王小明</td></tr><tr><td>第一組</td><td>李小華</td></tr><tr><td>第二組</td><td>陳小美</td></tr></tbody></table>
  <p>請先替換範本中的範例資料。姓名留白可只建立組別；限 .xlsx、2 MiB、100 組及 1000 筆資料。</p>
  <label>選擇分組 Excel<input type="file" accept=".xlsx" disabled={busy} onChange={e=>{
   const selected=e.target.files?.[0];e.target.value='';if(!selected)return;
   setFile(selected);setPreview(null);void run(()=>upload(selected,'preview'));
  }}/></label>
  {error&&<p className="error" role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
  {file&&!preview&&<button type="button" disabled={busy} onClick={()=>void run(()=>upload(file,'preview'))}>重新預覽分組名單</button>}
  {preview&&file&&<section aria-label="分組匯入預覽" className="notice"><h4>{file.name}</h4>
   <p>將新增 {preview.newTeams} 組、{preview.newStudents} 位學生；略過 {preview.skippedStudents} 筆重複學生。</p>
   {preview.groups.map(group=><details key={group.name}><summary>{group.name} · {group.teamId?'合併既有組別':'新增組別'} · {group.students.length} 位學生</summary>
    <ul>{group.students.map(student=><li key={student.name}>{student.name}{student.exists?'（已存在，略過）':''}</li>)}</ul>
   </details>)}
   <button type="button" disabled={busy} onClick={()=>void run(()=>upload(file,'commit'))}>確認匯入分組</button>
   <button type="button" className="secondary" disabled={busy} onClick={()=>{setFile(null);setPreview(null);setError('');}}>取消預覽</button>
  </section>}
 </details>;
}
