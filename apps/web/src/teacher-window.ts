const storageKey='quiz-teacher-tab';
let tab='';
let ready:Promise<void>|undefined;

export function teacherTab(){return tab;}

export function initializeTeacherWindow(){return ready??=initialize();}

async function initialize(){
 const saved=sessionStorage.getItem(storageKey);
 tab=saved??crypto.randomUUID();
 if(navigator.locks){
  // A duplicated window may inherit sessionStorage. Only the original window
  // may reuse that ID, including after a reload or Google OAuth redirect.
  while(!await claimWindow(tab))tab=crypto.randomUUID();
 }else if(window.opener){
  const navigation=performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming|undefined;
  if(navigation?.type==='navigate'&&!new URLSearchParams(location.search).has('google'))tab=crypto.randomUUID();
 }
 sessionStorage.setItem(storageKey,tab);
}

function claimWindow(id:string){
 return new Promise<boolean>((resolve,reject)=>{
  void navigator.locks.request('quiz-teacher-window-'+id,{ifAvailable:true},lock=>{
   resolve(Boolean(lock));
   if(lock)return new Promise<void>(()=>{}); // Released when the document unloads.
  }).catch(reject);
 });
}

export function teacherDownload(path:string){
 return '/api'+path+'?teacherTab='+encodeURIComponent(tab);
}
