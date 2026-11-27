export function renumberQuestions(questions:any[]){
 let group:string|undefined,ordinal=0;
 return questions.map(q=>{ordinal=q.groupKey===group?ordinal+1:1;group=q.groupKey;return {...q,label:String(ordinal)};});
}
export function moveQuestions(questions:any[],from:number,to:number){
 if(!questions[from] || !questions[to] || from===to)return questions;
 let start=from,end=from,target=to;
 if(questions[from].groupKey!==questions[to].groupKey){
  const sameGroup=(a:number,b:number)=>questions[a]?.groupKey===questions[b].groupKey;
  while(start>0 && sameGroup(start-1,from))start--;
  while(end+1<questions.length && sameGroup(end+1,from))end++;
  if(from<to){while(target+1<questions.length && sameGroup(target+1,to))target++;}
  else {while(target>0 && sameGroup(target-1,to))target--;}
 }
 const next=[...questions];
 const moved=next.splice(start,end-start+1);
 next.splice(from<to ? target+1-moved.length : target,0,...moved);
 return renumberQuestions(next);
}

export function validateQuestions(questions:any[]){
 for(const [i,q] of questions.entries()){
  const name='第 '+(i+1)+' 筆題目（題組 '+q.groupKey+' · 小題 '+q.label+'）',l=q.locator;
  if(!q.label.trim()||!q.groupKey.trim())throw Error(name+'：請填寫小題標號與題組。');
  if(l.kind==='cell'&&(!l.sheet.trim()||!/^[A-Z]{1,3}[1-9]\d*$/.test(l.address)))throw Error(name+'：請填寫工作表與回填儲存格，例如 G5。');
  if(l.kind==='cell'&&l.promptAddress&&!/^[A-Z]{1,3}[1-9]\d*$/.test(l.promptAddress))throw Error(name+'：題目儲存格格式無效，例如 C5。');
  if(l.kind==='text'||l.partial||l.start!==undefined||l.end!==undefined){
   if(!Number.isInteger(l.start)||!Number.isInteger(l.end)||l.start<0||l.end<=l.start)throw Error(name+'：請填寫有效的起始與結束位置，結束位置須大於起始位置。');
  }
  if(!q.primary?.trim()&&q.accepted?.trim())throw Error(name+'：可接受寫法須搭配主要標準答案。');
 }
}
