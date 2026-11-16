export function renumberQuestions(questions:any[]){
 let group:string|undefined,ordinal=0;
 return questions.map(q=>{ordinal=q.groupKey===group?ordinal+1:1;group=q.groupKey;return {...q,label:String(ordinal)};});
}
export function orderedQuestions(questions:any[],doc:any){
 const sheets:string[]=doc.source?.sheets??doc.source?.selections?.map((s:any)=>s.title)??[];
 const position=(q:any)=>{
  const l=q.locator;
  if(l.kind==='text')return [0,0,0,l.start];
  const match=/^([A-Z]{1,3})([1-9]\d*)$/.exec(l.address)!;
  const column=[...match[1]].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0);
  return [sheets.indexOf(l.sheet),Number(match[2]),column,l.start??0];
 };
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
 return renumberQuestions([...questions].sort((a,b)=>{const x=position(a),y=position(b);return x.map((n,i)=>n-y[i]).find(n=>n!==0)??0;}));
}
