export function pageRole(){
 const path=window.location.pathname.replace(/\/$/,'');
 if(path==='/teacher')return 'teacher';
 if(path==='/student')return 'student';
 if(path==='/projector')return 'projector';
 return null;
}
export async function api(path:string,body?:unknown,method=body===undefined?'GET':'POST'){
 const role=pageRole();
 const cookies=new URLSearchParams(document.cookie.split('; ').join('&'));
 const csrf=cookies.get('quiz_'+role+'_csrf')??cookies.get('quiz_csrf');
 const response=await fetch('/api'+path,{method,credentials:'same-origin',headers:{...(body instanceof FormData?{}:{'Content-Type':'application/json'}),...(role?{'X-Quiz-View':role}:{}),'X-CSRF-Token':csrf??''},body:body===undefined?undefined:body instanceof FormData?body:JSON.stringify(body)});
 const data=await response.json();if(!response.ok)throw Object.assign(new Error(data.message??'操作失敗'),{code:data.code});return data;
}
export function acceptSnapshot(current:any,incoming:any){return !current||incoming.viewVersion>=current.viewVersion?incoming:current;}
