export interface AnswerKey {primary_answer:string;accepted:string[];case_sensitive:boolean;}
export const normalized=(value:string)=>value.trim();
export function matches(value:string,key:AnswerKey){
 const fold=(s:string)=>key.case_sensitive?s:s.replace(/[A-Z]/g,c=>c.toLowerCase());
 return [key.primary_answer,...key.accepted].some(k=>fold(normalized(k))===fold(normalized(value)));
}
export function verdict(value:string,key?:AnswerKey){return key?(matches(value,key)?'CORRECT':'INCORRECT'):'PENDING';}
export function validAnswer(value:string,key?:AnswerKey){
 return value.length<=2000&&normalized(value).length>0&&(/[\p{L}\p{N}]/u.test(value)||!!key&&matches(value,key));
}
export function candidate(submissions:{id:string;rank:number;disqualified:boolean;answers:{final_verdict:string}[]}[]){
 const eligible=submissions.filter(s=>!s.disqualified);
 const pending=eligible.some(s=>s.answers.some(a=>a.final_verdict==='PENDING'));
 const scores=eligible.map(s=>({...s,correct:s.answers.filter(a=>a.final_verdict==='CORRECT').length})).filter(s=>s.correct>0).sort((a,b)=>b.correct-a.correct||a.rank-b.rank);
 return {pending,winner:scores[0]??null,threshold:scores[0]?.correct??0};
}
