// Text locators use the same UTF-16 offsets as String.slice and the notes exporter.
export function textPrompt(source:string,start:number,end:number){
 const limit=5000;
 const preceding=source.slice(Math.max(0,start-limit),start).split(/\r\n|[\r\n]/);
 let before=preceding.pop()!;
 const after=source.slice(end,end+limit).split(/[\r\n]/,1)[0];
 // A worksheet can put the answer line immediately below the question.
 if(!before.trim()&&!after.trim()&&preceding.length){
  const previous=preceding.at(-1)!.trim();
  if(previous&&!previous.includes('___'))before=previous+'\n'+before;
 }
 const blank=source.slice(start,Math.min(end,start+40));
 const target=before.includes('___')||after.includes('___')?'【'+blank+'】':blank;
 const room=limit-target.length;
 const left=Math.min(before.length,Math.max(Math.floor(room/2),room-after.length));
 return (before.slice(before.length-left)+target+after.slice(0,room-left)).trim();
}
