export function pageRole():'teacher'|'student'|'projector'|null{
 const path=window.location.pathname.replace(/\/$/,'');
 if(path==='/teacher')return 'teacher';
 if(path==='/student')return 'student';
 if(path==='/projector')return 'projector';
 return null;
}
export function studentTab(){
 const key='quiz-student-tab';
 let tab=sessionStorage.getItem(key);
 if(!tab){tab=crypto.randomUUID();sessionStorage.setItem(key,tab);}
 return tab;
}
export async function api(path:string,body?:unknown,method=body===undefined?'GET':'POST',view?:'teacher'|'student'|'projector'){
 const role=view??pageRole();
 const tab=role==='student'?studentTab():null;
 const cookies=new URLSearchParams(document.cookie.split('; ').join('&'));
 const csrf=tab?cookies.get('quiz_student_'+tab+'_csrf'):cookies.get('quiz_'+role+'_csrf')??cookies.get('quiz_csrf');
 const request:RequestInit={
  method,credentials:'same-origin',headers:{
   ...(body instanceof FormData?{}:{'Content-Type':'application/json'}),
   ...(role?{'X-Quiz-View':role}:{}),
   ...(tab?{'X-Quiz-Student-Tab':tab}:{}),
   'X-CSRF-Token':csrf??''
  }
 };
 if(body!==undefined)request.body=body instanceof FormData?body:JSON.stringify(body);
 const response=await fetch('/api'+path,request);
 const data=await response.json();if(!response.ok)throw Object.assign(new Error(data.message??'操作失敗'),{code:data.code,questionIds:data.questionIds});return data;
}
export function acceptSnapshot(current:any,incoming:any){return !current||incoming.viewVersion>=current.viewVersion?incoming:current;}
