export type DraftQuestion={id:string;prompt:string;groupKey:string;label:string;primary?:string;accepted?:string;caseSensitive?:boolean};
export type AnswerSuggestion={questionId:string;primaryAnswer:string|null;accepted:string[];note:string};
export type AnswerPreview=AnswerSuggestion&{original:DraftQuestion};
export function questionVersion(q:DraftQuestion){return JSON.stringify([q.id,q.prompt,q.groupKey,q.label,q.primary??'',q.accepted??'',q.caseSensitive??false]);}
export function aiBatches(questions:DraftQuestion[],context:string){
 const pending=questions.filter(q=>q.prompt.trim()&&!q.primary?.trim()&&!q.accepted?.trim());
 const batches:DraftQuestion[][]=[];
 let batch:DraftQuestion[]=[],size=context.length;
 for(const q of pending){
  if(batch.length&&(batch.length===20||size+q.prompt.length>30000)){batches.push(batch);batch=[];size=context.length;}
  batch.push({...q});size+=q.prompt.length;
 }
 if(batch.length)batches.push(batch);
 return batches;
}
export function applySuggestions<T extends DraftQuestion>(questions:T[],preview:AnswerPreview[]){
 let count=0;
 const byId=new Map(preview.map(p=>[p.questionId,p]));
 const updated=questions.map(q=>{
  const p=byId.get(q.id);
  if(!p?.primaryAnswer?.trim()||questionVersion(q)!==questionVersion(p.original)||q.primary?.trim()||q.accepted?.trim())return q;
  count++;
  return {...q,primary:p.primaryAnswer.trim(),accepted:p.accepted.map(a=>a.trim()).filter(Boolean).join('\n')};
 });
 return {questions:updated,count};
}
