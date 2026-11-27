import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createTeacherSession } from '../helpers/teacher.js';
import { it,expect } from 'vitest';
import { createApp } from '../../apps/server/src/app.js';
import { testDatabase } from '../helpers/database.js';
import { acquireInstanceLock } from '../../apps/server/src/classroom/realtime.js';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { io as connect, type Socket } from 'socket.io-client';
import { startOutbox } from '../../apps/server/src/classroom/realtime.js';
import { identity,installSocketAuth } from '../../apps/server/src/auth.js';
const origin='http://localhost:5173';
async function classroom(groupCount=2,teamCount=3,teamSize=2){
 const db=await testDatabase(),app=createApp(db.pool);await app.locals.engine.ready;
 const host=request.agent(app),h=(await createTeacherSession(host,'競速')).body;
 const base='/api/sessions/'+h.sessionId;
 const post=(path:string,body:any)=>host.post(base+path).set('Origin',origin).set('X-CSRF-Token',h.csrf).send(body);
 const put=(path:string,body:any)=>host.put(base+path).set('Origin',origin).set('X-CSRF-Token',h.csrf).send(body);
 const imported=(await host.post(base+'/imports').set('Origin',origin).set('X-CSRF-Token',h.csrf).attach('file',Buffer.from('___ '.repeat(groupCount*3)),'a.txt')).body;
 const questions=imported.questions;
 await put('/mapping',{documentId:imported.documentId,questions:questions.map((q:any,i:number)=>({...q,groupKey:String(Math.floor(i/3))}))});
 await put('/answer-keys',{keys:questions.map((q:any)=>({questionId:q.id,primaryAnswer:'yes'}))});
 await post('/confirm',{documentId:imported.documentId});
 const teams: Array<{teamId:string;members:Array<{agent:ReturnType<typeof request.agent>;csrf:string;cookie:string;who:NonNullable<Awaited<ReturnType<typeof identity>>>}>}>=[];
 for(const name of Array.from({length:teamCount},(_,i)=>String.fromCharCode(65+i))){
  const team=(await post('/teams',{name})).body,members=[];
  for(let i=0;i<teamSize;i++){
   const agent=request.agent(app);const joined=await agent.post('/api/join').set('Origin',origin).send({code:team.code,name:name+i});
   const token=(joined.headers['set-cookie'] as unknown as string[]).find(x=>x.startsWith('quiz_token='))!.split(';')[0].slice('quiz_token='.length);
   members.push({agent,cookie:'quiz_token='+token,csrf:joined.body.csrf,who:(await identity(db.pool,token))!});
  }teams.push({...team,members});
 }
 await post('/activate',{});
 const state=async()=> (await host.get(base+'/state')).body;
 const command=async(action:string,extra:any={})=>{const s=await state();return post('/commands',{requestId:randomUUID(),expectedVersion:s.version,roundId:s.round.id,action,...extra});};
 const submit=(team:number,member:number,roundId:string,answers:any,requestId=randomUUID())=>teams[team].members[member].agent.post(base+'/commands').set('Origin',origin).set('X-CSRF-Token',teams[team].members[member].csrf).send({action:'submit',requestId,roundId,answers});
 return {db,app,host,h,base,post,questions,teams,state,command,submit};
}
it('補答與定案一起儲存，待核對時回退全部修改，也可清除一格舊補答',async()=>{
 const f=await classroom(1,1,1);
 try{
  await f.db.pool.query('DELETE FROM answer_keys WHERE question_id IN (SELECT id FROM questions WHERE session_id=$1)',[f.h.sessionId]);
  await f.command('open');
  const opened=await f.state(),qs=opened.round.questions;
  await f.submit(0,0,opened.round.id,Object.fromEntries(qs.map((q:any)=>[q.id,'作答'])));
  await f.command('close');
  const attempt=await f.command('finalize',{answers:{[qs[0].id]:'待核對的補答'}});
  expect(attempt.body.code).toBe('REVIEW_INCOMPLETE');
  const review=await f.state();
  expect(review.supplements).toEqual([]);
  for(const q of qs)await f.command('verdict',{submissionId:review.submissions[0].id,questionId:q.id,verdict:'INCORRECT'});
  await f.command('supplement',{answers:{[qs[0].id]:'第一題舊補答',[qs[1].id]:'保留'}});
  const final=await f.command('finalize',{answers:{[qs[0].id]:'',[qs[2].id]:' 新補答 '}});
  expect(final.status).toBe(200);
  expect((await f.state()).results.map((r:any)=>r.answer)).toEqual(['','保留','新補答']);
 }finally{await f.db.close();}
});
it('無人答對可略過標準答案與補答留白定案，無標準答案也可直接定案',async()=>{
 const f=await classroom(2,1,1);
 try{
  await f.command('open');let state=await f.state();
  await f.submit(0,0,state.round.id,Object.fromEntries(state.round.questions.map((q:any)=>[q.id,'wrong'])));
  await f.command('close');
  await f.command('supplement',{answers:{[state.round.questions[0].id]:'教師答案'}});
  const before=await f.state(),body={action:'finalize',leaveBlank:true,requestId:randomUUID(),roundId:before.round.id,expectedVersion:before.version};
  await f.post('/commands',body).expect(200);await f.post('/commands',body).expect(200);
  state=await f.state();expect(state.results).toHaveLength(3);
  expect(state.results.every((r:any)=>r.answer===''&&r.source==='unanswered'&&!r.winning_team)).toBe(true);
  expect(state.leaderboard[0].correctCount).toBe(0);
  const student=(await f.teams[0].members[0].agent.get(f.base+'/state')).body;
  expect(student.results).toEqual(state.results);
  const exported=await f.post('/exports',{requestId:randomUUID(),format:'final-answers'});
  const output=await f.host.get('/api/exports/'+exported.body.id);
  expect(output.text??output.body.toString()).toContain('"","unanswered"');
  await f.db.pool.query('DELETE FROM answer_keys WHERE question_id IN (SELECT id FROM questions WHERE session_id=$1)',[f.h.sessionId]);
  await f.command('open');state=await f.state();
  await f.submit(0,0,state.round.id,Object.fromEntries(state.round.questions.map((q:any)=>[q.id,'wrong'])));
  await f.command('close');
  expect((await f.command('finalize',{leaveBlank:true})).body.code).toBe('REVIEW_INCOMPLETE');
  state=await f.state();
  for(const q of state.round.questions)await f.command('verdict',{submissionId:state.submissions[0].id,questionId:q.id,verdict:'INCORRECT'});
  expect((await f.command('finalize')).status).toBe(200);
  state=await f.state();expect(state.status).toBe('COMPLETED');expect(state.results).toHaveLength(6);
  expect(state.results.every((r:any)=>r.answer===''&&r.source==='unanswered')).toBe(true);
 }finally{await f.db.close();}
});
it('速度獎只給定案後最高答對數的前兩組，每個題組只發一次',async()=>{
 const f=await classroom(1,4,1);
 try{
  await f.command('open');const state=await f.state();
  for(const [team,correct] of [2,3,3,3].entries()){
   const submitted=await f.submit(team,0,state.round.id,Object.fromEntries(state.round.questions.map((q:any,i:number)=>[q.id,i<correct?'yes':'no'])));
   expect(submitted.status).toBe(200);
  }
  await f.command('close');expect((await f.state()).leaderboard.every((r:any)=>r.points===0)).toBe(true);
  await f.command('finalize');
  expect((await f.state()).leaderboard.map((r:any)=>[r.teamName,r.correctCount,r.lastBonus,r.points,r.rank])).toEqual([
   ['B',3,2,5,1],['C',3,1,4,2],['D',3,0,3,3],['A',2,0,2,4],
  ]);
 }finally{await f.db.close();}
});
it('排名累計答對與速度積分，同分並列，補答、取消資格與作廢不加分',async()=>{
 const f=await classroom(2,3,1);
 try{
  const student=async()=>(await f.teams[1].members[0].agent.get(f.base+'/state')).body;
  const screen=request.agent(f.app);
  const projectorCode=(await f.post('/projector',{})).body.code;
  await screen.post('/api/join').set('Origin',origin).send({code:projectorCode});
  const projected=async()=>(await screen.get(f.base+'/state').expect(200)).body;
  await f.command('open');let state=await f.state();
  expect(state.progress).toEqual({currentGroup:1,totalGroups:2,totalQuestions:6,questionStart:1,questionEnd:3,completedGroups:0});
  const answers=(questions:any[],n:number)=>Object.fromEntries(questions.map((q:any,i:number)=>[q.id,i<n?'yes':'no']));
  for(const [team,count] of [[0,2],[1,1],[2,3]])await f.submit(team,0,state.round.id,answers(state.round.questions,count));
  expect((await student()).leaderboard.map((r:any)=>r.correctCount)).toEqual([0,0,0]);
  await f.command('close');state=await f.state();
  await f.command('verdict',{submissionId:state.submissions[1].id,questionId:state.round.questions[1].id,verdict:'CORRECT'});
  await f.command('qualification',{submissionId:state.submissions[2].id,disqualified:true,reason:'覆核'});
  expect((await student()).leaderboard.map((r:any)=>r.correctCount)).toEqual([0,0,0]);
  state=await f.state();const finalize={requestId:randomUUID(),action:'finalize',roundId:state.round.id,expectedVersion:state.version};
  await f.post('/commands',finalize).expect(200);await f.post('/commands',finalize).expect(200);
  state=await f.state();expect(state.leaderboard.map((r:any)=>[r.teamName,r.correctCount,r.points,r.rank])).toEqual([['A',2,4,1],['B',2,3,2],['C',0,0,3]]);
  expect((await student()).leaderboard).toEqual(state.leaderboard);
  expect((await projected()).leaderboard).toBeUndefined();
  for(const row of state.leaderboard)expect(Object.keys(row).sort()).toEqual(['teamId','teamName','correctCount','points','lastCorrect','lastBonus','rank','retired'].sort());
  await f.command('open');state=await f.state();await f.submit(2,0,state.round.id,answers(state.round.questions,3));
  await f.app.locals.engine.interruptOpenRounds();await f.command('recover',{recovery:'restart'});await f.command('open');state=await f.state();
  expect(state.progress).toEqual({currentGroup:2,totalGroups:2,totalQuestions:6,questionStart:4,questionEnd:6,completedGroups:1});
  expect(state.leaderboard.map((r:any)=>r.correctCount)).toEqual([2,2,0]);
  await f.submit(1,0,state.round.id,answers(state.round.questions,1));await f.submit(2,0,state.round.id,answers(state.round.questions,2));
  await f.command('close');await f.command('finalize');state=await f.state();
  expect(state.progress.completedGroups).toBe(2);expect(state.leaderboard.map((r:any)=>[r.teamName,r.correctCount,r.points,r.rank])).toEqual([['A',2,4,1],['B',3,4,1],['C',2,4,1]]);
  const finalScreen=await projected();
  expect(finalScreen.leaderboard).toEqual(state.leaderboard);
  expect(finalScreen.leaderboard).toEqual((await student()).leaderboard);
  expect(finalScreen.keys).toBeUndefined();
  expect(finalScreen.submissions).toBeUndefined();
  const before=(await student()).viewVersion;
  await f.host.delete(f.base+'/teams/'+f.teams[0].teamId).set('Origin',origin).set('X-CSRF-Token',f.h.csrf).send({}).expect(200);
  const after=await student();expect(after.viewVersion).toBeGreaterThan(before);expect(after.leaderboard.find((r:any)=>r.teamName==='A')).toMatchObject({correctCount:2,points:4,rank:1,retired:true});
 }finally{await f.db.close();}
});
it('兩隊交替得標各自冷卻，非得標組答對也計入答對率，連勝不累加且作廢重開沿用歷史',async()=>{
 const f=await classroom(4,3,1);
 try{
  let sequence=1000n;
  const submitAt=async(team:number,state:any,correct:number)=>f.app.locals.engine.execute(f.h.sessionId,f.teams[team].members[0].who,
   {action:'submit',requestId:randomUUID(),roundId:state.round.id,answers:Object.fromEntries(state.round.questions.map((q:any,i:number)=>[q.id,i<correct?'yes':'no']))},
   {time:state.round.openedAt+8000,sequence:++sequence});
  await f.command('open');let state=await f.state();expect(state.round.cooldowns).toEqual([]);
  await submitAt(0,state,3);await submitAt(1,state,3);await f.command('close');await f.command('finalize');
  await f.command('open');state=await f.state();expect(state.round.cooldowns).toHaveLength(1);
  expect(state.round.cooldowns[0]).toMatchObject({teamId:f.teams[0].teamId,durationMs:8000});
  await submitAt(1,state,3);await submitAt(0,state,1);await f.command('close');await f.command('finalize');
  await f.command('open');state=await f.state();
  const byTeam=Object.fromEntries(state.round.cooldowns.map((c:any)=>[c.teamId,c]));
  expect(byTeam[f.teams[0].teamId]).toMatchObject({durationMs:3800,lookback:2,correctCount:4,totalQuestions:6});
  expect(byTeam[f.teams[1].teamId]).toMatchObject({durationMs:8000,lookback:1,correctCount:6,totalQuestions:6});
  for(const [i,team] of f.teams.entries()){
   const own=(await team.members[0].agent.get(f.base+'/state')).body;
   expect(own.round.cooldowns).toBeUndefined();expect(own.round.cooldown?.durationMs??0).toBe([3800,8000,0][i]);
   expect(own.round.eligibleAt).toBe(state.round.openedAt+[3800,8000,0][i]);
   expect((await team.members[0].agent.get(f.base+'/state')).body.round.cooldown).toEqual(own.round.cooldown);
  }
  await submitAt(1,state,3);await f.app.locals.engine.interruptOpenRounds();await f.command('recover',{recovery:'restart'});await f.command('open');
  state=await f.state();expect(Object.fromEntries(state.round.cooldowns.map((c:any)=>[c.teamId,c.durationMs]))).toEqual({[f.teams[1].teamId]:8000,[f.teams[0].teamId]:3800});
  await submitAt(1,state,3);await f.command('close');await f.command('finalize');await f.command('open');state=await f.state();
  expect(state.round.cooldowns).toHaveLength(1);expect(state.round.cooldowns[0]).toMatchObject({teamId:f.teams[1].teamId,durationMs:8000,lookback:1,totalQuestions:9});
 }finally{await f.db.close();}
});
it('未開題可返回準備並刪題重編，首次開題後不可返回',async()=>{
 const f=await classroom(2,1,1);
 try{
  const initial=await f.state(),member=f.teams[0].members[0];
  expect(initial.canReturnToPreparation).toBe(true);
  await member.agent.post(f.base+'/return-to-preparation').set('Origin',origin).set('X-CSRF-Token',member.csrf).send({expectedVersion:initial.version}).expect(403);
  expect((await f.post('/return-to-preparation',{expectedVersion:initial.version-1})).body.code).toBe('VERSION_CONFLICT');
  await f.post('/return-to-preparation',{expectedVersion:initial.version}).expect(200);
  const prepared=await f.state();expect(prepared.status).toBe('PREPARED');expect(prepared.round).toBeNull();expect(prepared.keys).toHaveLength(6);expect(prepared.teams).toEqual(initial.teams);
  expect((await member.agent.get(f.base+'/state')).body.round).toBeNull();
  expect((await f.db.pool.query('SELECT * FROM rounds')).rowCount).toBe(0);
  const imported=(await f.host.get(f.base+'/imports')).body,remaining=imported.questions.slice(4).map((q:any)=>({...q,groupKey:'old-group-2',label:'99'}));
  await f.host.put(f.base+'/mapping').set('Origin',origin).set('X-CSRF-Token',f.h.csrf).send({documentId:imported.documents[0].id,questions:remaining,confirm:true}).expect(200);
  await f.post('/activate',{}).expect(200);
  const ready=await f.state();expect(ready.round.label).toBe('1');expect(ready.round.questions.map((q:any)=>q.label)).toEqual(['1','2']);expect(ready.round.questions.map((q:any)=>q.id)).toEqual(remaining.map((q:any)=>q.id));expect(ready.round.id).not.toBe(initial.round.id);
  expect((await f.command('open')).status).toBe(200);
  const opened=await f.state();expect(opened.canReturnToPreparation).toBe(false);
  expect((await f.post('/return-to-preparation',{expectedVersion:opened.version})).body.code).toBe('ACTIVITY_STARTED');
  const student=(await member.agent.get(f.base+'/state')).body;expect(student.round.label).toBe('1');expect(student.round.questions.map((q:any)=>q.label)).toEqual(['1','2']);
  await f.command('close');const closed=await f.state();expect((await f.post('/return-to-preparation',{expectedVersion:closed.version})).body.code).toBe('ACTIVITY_STARTED');
 }finally{await f.db.close();}
});
it('開放搶答與返回準備同時請求，只允許其中一個成功',async()=>{
 const f=await classroom(1,1,1);
 try{
  const initial=await f.state();
  const results=await Promise.all([f.post('/commands',{requestId:randomUUID(),action:'open',roundId:initial.round.id,expectedVersion:initial.version}),f.post('/return-to-preparation',{expectedVersion:initial.version})]);
  expect(results.filter(r=>r.status===200)).toHaveLength(1);
  const state=await f.state();
  if(state.status==='PREPARED'){expect(state.round).toBeNull();expect((await f.db.pool.query('SELECT * FROM rounds')).rowCount).toBe(0);}
  else {expect(state.round.status).toBe('OPEN');expect(state.canReturnToPreparation).toBe(false);}
 }finally{await f.db.close();}
});
it('同組競爭只存完整首份；拒收不占額度，關題後冪等，三題降至一題與下一題重設',async()=>{
 const f=await classroom();
 try{
  const initial=await f.state(),roundId=initial.round.id,ids=initial.round.questions.map((q:any)=>q.id);
  const expectedQuestions=f.questions.slice(0,3).map(({id,prompt}:any,i:number)=>({id,label:String(i+1),prompt}));
  expect(initial.round.questions).toEqual(expectedQuestions);
  const waiting=(await f.teams[0].members[0].agent.get(f.base+'/state')).body;
  expect(waiting.round.questions.every((q:any)=>!('prompt' in q))).toBe(true);
  expect((await f.command('open')).status).toBe(200);
  expect((await f.command('open',{roundId:initial.rounds[1].id})).body.code).toBe('REVIEW_INCOMPLETE');
  expect((await f.submit(0,0,roundId,{[ids[0]]:'yes'})).body.code).toBe('INVALID_ANSWERS');
  const answers=Object.fromEntries(ids.map((id:string,i:number)=>[id,i===0?' yes ':'no'])),requestId=randomUUID();
  const other=f.teams[1].members[0].agent;
  const before=(await other.get(f.base+'/state')).body;
  expect(before.round.questions).toEqual(expectedQuestions);
  const competing=await Promise.all([f.submit(0,0,roundId,answers,requestId),f.submit(0,1,roundId,Object.fromEntries(ids.map((id:string)=>[id,'wrong'])))]);
  expect(competing.every(r=>r.status===200)).toBe(true);
  expect((await f.db.pool.query('SELECT * FROM submissions')).rowCount).toBe(1);
  expect((await f.db.pool.query('SELECT * FROM submission_answers')).rowCount).toBe(3);
  const after=(await other.get(f.base+'/state')).body;
  expect(after.viewVersion).toBe(before.viewVersion);expect(after.submission).toBeNull();
  expect((await f.submit(1,0,roundId,answers)).status).toBe(200);
  expect((await f.submit(2,0,roundId,Object.fromEntries(ids.map((id:string)=>[id,'no'])))).status).toBe(200);
  const studentState=(await f.teams[0].members[0].agent.get(f.base+'/state')).body;
  expect(studentState.submissions).toBeUndefined();expect(studentState.candidate).toBeUndefined();expect(studentState.keys).toBeUndefined();
  const {leaderboard: standings,...privateRoundState}=studentState;
  expect(JSON.stringify(privateRoundState)).not.toContain('rank');
  expect(standings).toEqual(before.leaderboard);
  expect((await f.command('close')).status).toBe(200);
  const reviewStudent=(await other.get(f.base+'/state')).body;
  expect(reviewStudent.round.status).toBe('REVIEWING');
  expect(Object.keys(reviewStudent).sort()).toEqual(['sessionId','title','status','role','teamName','teamId','viewVersion','serverTime','round','submission','results','progress','leaderboard'].sort());
  const retry=await f.submit(0,0,roundId,answers,requestId);expect(retry.status).toBe(200);expect(retry.body).toEqual(competing[0].body);
  expect((await f.submit(0,0,roundId,{...answers,[ids[0]]:'different'},requestId)).body.code).toBe('REQUEST_CONFLICT');
  let state=await f.state();expect(state.candidate.threshold).toBe(1);expect(state.candidate.winner.team_id).toBe(f.teams[0].teamId);
  const finalizeId=randomUUID(),version=state.version;
  expect((await f.post('/commands',{action:'finalize',roundId,requestId:finalizeId,expectedVersion:version})).status).toBe(200);
  expect((await f.post('/commands',{action:'finalize',roundId,requestId:finalizeId,expectedVersion:version})).status).toBe(200);
  const finals=(await f.db.pool.query('SELECT * FROM final_answers WHERE round_id=$1',[roundId])).rows;
  const published=(await other.get(f.base+'/state')).body.results;
  for(const q of expectedQuestions)expect(published.find((r:any)=>r.question_id===q.id)?.prompt).toBe(q.prompt);
  expect(finals.filter(r=>r.source==='student')).toHaveLength(1);expect(finals.filter(r=>r.source==='teacher_correction')).toHaveLength(2);
  expect((await f.command('open')).status).toBe(200);state=await f.state();
  const second=state.round.id,secondIds=state.round.questions.map((q:any)=>q.id),all=Object.fromEntries(secondIds.map((id:string)=>[id,'yes']));
  expect((await f.submit(0,0,second,all)).body.code).toBe('COOLDOWN_ACTIVE');
  expect((await f.submit(1,0,second,all)).status).toBe(200);
  await f.command('close');state=await f.state();expect(state.candidate.threshold).toBe(3);
  expect((await f.command('finalize')).status).toBe(200);expect((await f.state()).status).toBe('COMPLETED');
  expect((await f.command('open',{roundId})).body.code).toBe('ROUND_FROZEN');
 }finally{await f.db.close();}
});
it('調組及刪組保留既有作答與結果，刪除教室會撤銷所有入口',async()=>{
 const f=await classroom(1,2,1);
 try{
  const [a,b]=f.teams,member=a.members[0];
  const change=(method:'patch'|'delete',path:string,body:object={})=>f.host[method](path).set('Origin',origin).set('X-CSRF-Token',f.h.csrf).send(body);
  await f.command('open');
  const {round}=await f.state(),answers=Object.fromEntries(round.questions.map((q:any)=>[q.id,'yes']));
  const requestId=randomUUID();
  const accepted=await f.submit(0,0,round.id,answers,requestId);
  expect(accepted.status).toBe(200);
  await change('patch',f.base+'/members/'+member.who.member_id,{teamId:b.teamId}).expect(200);
  expect((await member.agent.get('/api/me')).body.team_id).toBe(b.teamId);
  const fromOldPage=(requestId:string)=>member.agent.post(f.base+'/commands').set('Origin',origin)
   .set('X-CSRF-Token',member.csrf).send({requestId,roundId:round.id,action:'submit',answers,expectedTeamId:a.teamId});
  expect((await fromOldPage(randomUUID())).body.code).toBe('TEAM_CHANGED');
  expect((await fromOldPage(requestId)).body).toEqual(accepted.body);
  expect((await member.agent.get(f.base+'/state')).body.submission).toBeNull();
  const roster=(await f.host.get(f.base+'/groups')).body;
  expect(roster.find((g:any)=>g.id===a.teamId).members).toHaveLength(0);
  expect(roster.find((g:any)=>g.id===b.teamId).members).toHaveLength(2);
  await change('delete',f.base+'/teams/'+a.teamId).expect(200);
  await f.command('close');await f.command('finalize');
  const state=await f.state();expect(state.results[0].winning_team).toBe('A');
  const guest=request.agent(f.app);
  await guest.post('/api/join').set('Origin',origin).send({name:'新生',code:roster.find((g:any)=>g.id===a.teamId).code}).expect(401);
  await change('delete','/api/teacher/rooms/'+f.h.sessionId).expect(200);
  expect((await f.host.get('/api/teacher/rooms')).body).toEqual([]);
  await member.agent.get('/api/me').expect(401);
  await guest.post('/api/join').set('Origin',origin).send({name:'新生',code:roster.find((g:any)=>g.id===b.teamId).code}).expect(401);
 }finally{await f.db.close();}
});
it('動態冷卻毫秒邊界、同時戳序號、人工核對與補答、資格恢復及重啟保留',async()=>{
 const f=await classroom();
 try{
  await f.db.pool.query('DELETE FROM answer_keys');
  await f.command('open');let state=await f.state(),roundId=state.round.id,ids=state.round.questions.map((q:any)=>q.id);
  const answers=Object.fromEntries(ids.map((id:string)=>[id,'yes']));
  await f.submit(0,0,roundId,answers);
  await f.app.locals.engine.interruptOpenRounds();expect((await f.state()).round.status).toBe('INTERRUPTED');
  expect((await f.command('recover',{recovery:'review'})).status).toBe(200);
  expect((await f.command('finalize')).body.code).toBe('REVIEW_INCOMPLETE');
  state=await f.state();const submissionId=state.submissions[0].id;
  for(let i=0;i<3;i++)expect((await f.command('verdict',{submissionId,questionId:ids[i],verdict:i===0?'CORRECT':'INCORRECT'})).status).toBe(200);
  expect((await f.command('qualification',{submissionId,disqualified:true,reason:'測試撤銷'})).status).toBe(200);
  expect((await f.state()).candidate.winner).toBeNull();
  await f.command('qualification',{submissionId,disqualified:false,reason:'恢復'});
  expect((await f.command('finalize')).body.code).toBe('FINAL_ANSWER_MISSING');
  expect((await f.command('finalize',{leaveBlank:true})).body.code).toBe('BLANK_NOT_ALLOWED');
  expect((await f.db.pool.query('SELECT * FROM final_answers')).rowCount).toBe(0);
  await f.command('supplement',{answers:{[ids[1]]:'老師二',[ids[2]]:'老師三'}});await f.command('finalize');await f.command('open');
  state=await f.state();roundId=state.round.id;ids=state.round.questions.map((q:any)=>q.id);
  const secondAnswers=Object.fromEntries(ids.map((id:string)=>[id,'yes']));
  const engine=f.app.locals.engine,who=f.teams[0].members[0].who;
  expect(state.round.cooldowns[0]).toMatchObject({durationMs:5333,correctCount:1,totalQuestions:3});
  const deadline=state.round.cooldowns[0].eligibleAt;
  await expect(engine.execute(f.h.sessionId,who,{action:'submit',requestId:randomUUID(),roundId,answers:secondAnswers},{time:deadline-1,sequence:1000n})).rejects.toMatchObject({code:'COOLDOWN_ACTIVE'});
  await engine.execute(f.h.sessionId,who,{action:'submit',requestId:randomUUID(),roundId,answers:secondAnswers},{time:deadline,sequence:1001n});
  await engine.execute(f.h.sessionId,f.teams[1].members[0].who,{action:'submit',requestId:randomUUID(),roundId,answers:secondAnswers},{time:deadline,sequence:1002n});
  const rows=(await f.db.pool.query('SELECT s.*,s.received_at-r.opened_at AS elapsed FROM submissions s JOIN rounds r ON r.id=s.round_id WHERE s.round_id=$1 ORDER BY rank',[roundId])).rows;
  expect(rows.map(r=>r.elapsed)).toEqual(['5333','5333']);expect(rows.map(r=>r.receipt_sequence)).toEqual(['1001','1002']);
  await engine.interruptOpenRounds();await f.command('recover',{recovery:'restart'});
  const rounds=(await f.db.pool.query('SELECT status,attempt FROM rounds WHERE group_id=(SELECT group_id FROM rounds WHERE id=$1) ORDER BY attempt',[roundId])).rows;
  expect(rounds).toEqual([{status:'VOID',attempt:1},{status:'PREPARED',attempt:2}]);
  expect((await f.db.pool.query('SELECT * FROM submissions WHERE round_id=$1',[roundId])).rowCount).toBe(2);
  const audit=(await f.db.pool.query('SELECT * FROM adjudication_events')).rows;expect(audit).toHaveLength(7);
  expect((await f.command('open')).status).toBe(200);
  const reopened=(await f.state()).round;
  expect(reopened.id).not.toBe(roundId);
  expect(reopened.openedAt).toBeGreaterThan(state.round.openedAt);
  expect((await f.submit(0,0,reopened.id,secondAnswers)).body.code).toBe('COOLDOWN_ACTIVE');
  expect((await f.submit(1,0,reopened.id,secondAnswers)).status).toBe(200);
  expect((await f.db.pool.query('SELECT rank FROM submissions WHERE round_id=$1',[reopened.id])).rows).toEqual([{rank:1}]);
 }finally{await f.db.close();}
});
it('第二個實例不能取得命令處理鎖',async()=>{
 const db=await testDatabase();let lock;
 try{lock=await acquireInstanceLock(db.pool);await expect(acquireInstanceLock(db.pool)).rejects.toThrow('另一個');}
 finally{lock?.release(true);await db.close();}
});
it('關題同佇列與失敗回滾，無得標時上上題得標組仍有六成冷卻',async()=>{
 const f=await classroom(3);
 try{
  await f.command('open');let state=await f.state();let roundId=state.round.id;
  const answers=Object.fromEntries(state.round.questions.map((q:any)=>[q.id,'yes']));
  const requestId=randomUUID();
  await f.db.pool.query("CREATE FUNCTION fail_answer() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RAISE EXCEPTION ''test rollback''; END'; CREATE TRIGGER fail_answer BEFORE INSERT ON submission_answers FOR EACH ROW EXECUTE FUNCTION fail_answer()");
  expect((await f.submit(0,0,roundId,answers,requestId)).status).toBe(500);
  expect((await f.db.pool.query('SELECT * FROM submissions')).rowCount).toBe(0);
  await f.db.pool.query('DROP TRIGGER fail_answer ON submission_answers');
  expect((await f.submit(0,0,roundId,answers,requestId)).status).toBe(200);
  expect((await f.post('/commands',{action:'close',roundId,requestId:randomUUID(),expectedVersion:0})).body.code).toBe('VERSION_CONFLICT');
  await f.command('close');await f.command('finalize');await f.command('open');
  state=await f.state();roundId=state.round.id;
  const bad=Object.fromEntries(state.round.questions.map((q:any)=>[q.id,'no']));
  const responses=await Promise.all([
   f.submit(1,0,roundId,bad),
   f.post('/commands',{action:'close',roundId,requestId:randomUUID(),expectedVersion:state.version}),
   f.submit(2,0,roundId,bad)
  ]);
  expect(responses[0].status).toBe(200);expect(responses[1].status).toBe(200);expect(responses[2].body.code).toBe('ROUND_NOT_OPEN');
  await f.command('finalize');state=await f.state();
  expect(state.results.filter((r:any)=>r.round_id===roundId).every((r:any)=>r.source==='teacher_no_winner')).toBe(true);
  await f.command('open');state=await f.state();
  const all=Object.fromEntries(state.round.questions.map((q:any)=>[q.id,'yes']));
  expect(state.round.cooldowns[0]).toMatchObject({teamId:f.teams[0].teamId,durationMs:3450,lookback:2,accuracy:0.5});
  expect((await f.submit(0,0,state.round.id,all)).body.code).toBe('COOLDOWN_ACTIVE');
  await f.app.locals.engine.execute(f.h.sessionId,f.teams[0].members[0].who,{action:'submit',requestId:randomUUID(),roundId:state.round.id,answers:all},{time:state.round.cooldowns[0].eligibleAt,sequence:1000n});
 }finally{await f.db.close();}
});
it('五十位組員競速：各組唯一、原始順位、角色通知與收件至快照延遲',async()=>{
 const f=await classroom(1,10,5);
 const server=createServer(f.app),io=new Server(server),sockets:Socket[]=[];
 installSocketAuth(io,f.db.pool);
 let stop=async()=>{};
 try{
  await f.command('open');
  const current=await f.state(),roundId=current.round.id;
  const projectorCode=(await f.post('/projector',{})).body.code;
  const screen=request.agent(f.app);
  const joined=await screen.post('/api/join').set('Origin',origin).send({code:projectorCode});
  expect(joined.status).toBeLessThan(300);
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  const port=(server.address() as {port:number}).port;
  const members=f.teams.flatMap(team=>team.members);
  async function socket(cookie:string){
   const s=connect('http://127.0.0.1:'+port,{autoConnect:false,forceNew:true,transports:['websocket'],extraHeaders:{Origin:origin,Cookie:cookie}});
   sockets.push(s);
   await new Promise<void>((resolve,reject)=>{s.once('connect',resolve);s.once('connect_error',reject);s.connect();});
   return s;
  }
  const clients=await Promise.all(members.map(m=>socket(m.cookie)));
  const screenCookie=(joined.headers['set-cookie'] as unknown as string[]).map(c=>c.split(';')[0]).join('; ');
  const projected=await socket(screenCookie);
  const seen=new Map<string,number>();
  const capture=async()=>{
   const state=(await screen.get(f.base+'/state')).body;
   expect(state.submissions).toBeUndefined();expect(state.keys).toBeUndefined();
   for(const t of state.teams??[])if(t.submitted&&!seen.has(t.id))seen.set(t.id,Date.now());
  };
  let projectError:unknown;
  projected.on('state.changed',()=>void capture().catch(e=>{projectError=e;}));
  const received=clients.map((s,i)=>new Promise<number>((resolve,reject)=>{
   s.on('state.changed',async event=>{
    try{
     expect(Object.keys(event).sort()).toEqual(['eventId','viewVersion']);
     const own=(await members[i].agent.get(f.base+'/state')).body;
     expect(own.teams).toBeUndefined();expect(own.keys).toBeUndefined();
     if(own.submission)resolve(Date.now());
    }catch(e){reject(e);}
   });
  }));
  // Exclude preparation and opening events from the benchmark.
  await f.db.pool.query('UPDATE outbox SET delivered_at=now()');
  // A deferred trigger timestamps the end of each successful transaction in the test schema.
  await f.db.pool.query("CREATE TABLE commit_times(team_id uuid PRIMARY KEY,ms bigint); CREATE FUNCTION record_commit() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN INSERT INTO commit_times VALUES(NEW.team_id,floor(extract(epoch from clock_timestamp())*1000)); RETURN NULL; END'; CREATE CONSTRAINT TRIGGER submission_commit AFTER INSERT ON submissions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION record_commit()");
  stop=startOutbox(io,f.db.pool);
  const answers=Object.fromEntries(current.round.questions.map((q:any)=>[q.id,'yes']));
  const responses=await Promise.all(members.map((_,i)=>f.submit(Math.floor(i/5),i%5,roundId,answers)));
  expect(responses.every(r=>r.status===200)).toBe(true);
  const latency=await Promise.all(received);
  await expect.poll(()=>seen.size,{timeout:5000}).toBe(10);expect(projectError).toBeUndefined();
  const rows=(await f.db.pool.query('SELECT team_id,rank,received_at FROM submissions ORDER BY received_at,receipt_sequence')).rows;
  expect(rows.map(r=>r.rank)).toEqual(Array.from({length:10},(_,i)=>i+1));
  expect(new Set(rows.map(r=>r.team_id)).size).toBe(10);
  function p95(values:number[]){return values.sort((a,b)=>a-b)[Math.ceil(values.length*.95)-1];}
  const commits=new Map<string,number>((await f.db.pool.query('SELECT * FROM commit_times')).rows.map(r=>[r.team_id,Number(r.ms)]));
  const memberMs=p95(latency.map((time,i)=>time-commits.get(f.teams[Math.floor(i/5)].teamId)!));
  const projectorMs=p95(rows.map(r=>seen.get(r.team_id)!-commits.get(r.team_id)!));
  console.log('交易提交至快照 p95（毫秒）',JSON.stringify({memberMs,projectorMs}));
  expect(Math.max(memberMs,projectorMs)).toBeLessThanOrEqual(1000);
 }finally{await stop();for(const s of sockets)s.disconnect();await io.close();await f.db.close();}
},60000);
it('兩份 CSV 在組別 ID 後列出課堂題號、組名及送出時的組員',async()=>{
 const f=await classroom(1,2,2);
 try{
  const download=async(format:string)=>{
   const job=await f.post('/exports',{format,requestId:randomUUID()}).expect(201);
   return (await f.host.get('/api/exports/'+job.body.id).expect(200)).text.trim().split('\r\n');
  };
  await f.command('open');
  const {round}=await f.state();
  const answers=Object.fromEntries(round.questions.map((q:any)=>[q.id,'yes']));
  await f.submit(0,0,round.id,answers).expect(200);
  await f.submit(1,0,round.id,answers).expect(200);
  await f.host.patch(f.base+'/members/'+f.teams[0].members[1].who.member_id)
   .set('Origin',origin).set('X-CSRF-Token',f.h.csrf).send({teamId:f.teams[1].teamId}).expect(200);
  await f.command('close');await f.command('finalize');
  const submissions=await download('submissions'),finals=await download('final-answers');
  expect(submissions[0]).toContain('"Team_ID","Question_Number","Team_Name","Team_Members","Submitted_Answer"');
  expect(finals[0]).toContain('"Winning_Team_ID","Question_Number","Winning_Team_Name","Winning_Team_Members","Final_Answer"');
  expect(submissions).toHaveLength(7);expect(finals).toHaveLength(4);
  for(let i=1;i<=3;i++){
   const winner='"'+f.teams[0].teamId+'","題組 1 · 小題 '+i+'","A","A0、A1"';
   expect(finals[i]).toContain(winner);expect(submissions[i]).toContain(winner);
   expect(submissions[i+3]).toContain('"'+f.teams[1].teamId+'","題組 1 · 小題 '+i+'","B","B0、B1"');
  }
  // Older submissions predate the roster snapshot.
  await f.db.pool.query('UPDATE submissions SET member_names=NULL WHERE team_id=$1',[f.teams[0].teamId]);
  expect((await download('final-answers'))[1]).toContain('"題組 1 · 小題 1","A","A0"');
 }finally{await f.db.close();}
});

it('主 CSV 保留待核對、作廢與取消資格；零提交保存在最終答案表，下載只限老師',async()=>{
 const f=await classroom(1);
 try{
  const screen=request.agent(f.app);
  const projector=(await f.post('/projector',{})).body;
  await screen.post('/api/join').set('Origin',origin).send({code:projector.code});
  const exp=async(format:string)=>{
   const result=await f.post('/exports',{format,requestId:randomUUID()});expect(result.status).toBe(201);
   const path='/api/exports/'+result.body.id;
   for(const client of [screen,f.teams[0].members[0].agent])expect((await client.get(path)).status).toBe(403);
   return (await f.host.get(path)).text.trim().split('\r\n');
  };
  await f.db.pool.query('DELETE FROM answer_keys');
  await f.command('open');
  const s=await f.state(),answers=Object.fromEntries(s.round.questions.map((q:any)=>[q.id,'原文']));
  expect(await exp('submissions')).toHaveLength(1);
  await f.submit(0,0,s.round.id,answers);
  const pending=await exp('submissions');expect(pending).toHaveLength(4);
  expect(pending[1]).toMatch(/"OPEN","","","","pending","false"$/);
  await f.app.locals.engine.interruptOpenRounds();await f.command('recover',{recovery:'restart'});
  await f.command('open');
  const second=await f.state();await f.submit(1,0,second.round.id,answers);await f.command('close');
  const review=await f.state();await f.command('qualification',{submissionId:review.submissions[0].id,disqualified:true,reason:'覆核'});
  await f.command('supplement',{answers});await f.command('finalize');
  const rows=await exp('submissions');expect(rows).toHaveLength(7);
  expect(rows.slice(1,4).every(row=>row.includes('"VOID","","","","pending","false"'))).toBe(true);
  expect(rows.slice(4).every(row=>row.endsWith('"teacher_no_winner","pending","true"'))).toBe(true);
  expect(await exp('final-answers')).toHaveLength(4);
  // Distinct test classroom: a finalized round with no student submissions.
  const zero=await classroom(1);
  try{
   await zero.command('open');await zero.command('close');await zero.command('finalize');
   for(const [format,count] of [['submissions',1],['final-answers',4]] as const){
    const job=await zero.post('/exports',{format,requestId:randomUUID()});
    const text=(await zero.host.get('/api/exports/'+job.body.id)).text;
    expect(text.trim().split('\r\n')).toHaveLength(count);
    if(format==='final-answers')expect(text).toContain('"","題組 1 · 小題 1","","","yes","teacher_no_winner"');
   }
  }finally{await zero.db.close();}
 }finally{await f.db.close();}
});

it('老師移除學生保留作答、撤銷所有憑證並拒絕越權與換組',async()=>{
 const f=await classroom(1,1,2);
 try{
  const member=f.teams[0].members[0],other=f.teams[0].members[1],id=member.who.member_id;
  const endpoint=f.base+'/members/'+id;
  const remove=(csrf=f.h.csrf)=>f.host.delete(endpoint).set('Origin',origin).set('X-CSRF-Token',csrf).send({});
  await request(f.app).delete(endpoint).set('Origin',origin).send({}).expect(401);
  await remove('invalid').expect(403);
  await member.agent.delete(endpoint).set('Origin',origin).set('X-CSRF-Token',member.csrf).send({}).expect(403);
  const outsider=request.agent(f.app),foreign=(await createTeacherSession(outsider,'其他教室')).body;
  await outsider.delete(endpoint).set('Origin',origin).set('X-CSRF-Token',foreign.csrf).send({}).expect(403);
  await f.host.delete(f.base+'/members/'+randomUUID()).set('Origin',origin).set('X-CSRF-Token',f.h.csrf).send({}).expect(404);
  await f.command('open');
  const state=await f.state(),answers=Object.fromEntries(state.round.questions.map((q:any)=>[q.id,'yes']));
  await f.submit(0,0,state.round.id,answers).expect(200);
  const before=(await f.db.pool.query('SELECT * FROM submissions')).rows;
  // Multiple credentials for the same member must all be revoked.
  await f.db.pool.query(`INSERT INTO credentials(id,session_id,team_id,member_id,role,token_hash,csrf_hash,expires_at)
   SELECT $2,session_id,team_id,member_id,role,$3,csrf_hash,expires_at FROM credentials WHERE id=$1`,[member.who.id,randomUUID(),randomUUID()]);
  await remove().expect(200);
  expect((await f.db.pool.query('SELECT removed_at FROM members WHERE id=$1',[id])).rows[0].removed_at).not.toBeNull();
  expect((await f.db.pool.query('SELECT * FROM credentials WHERE member_id=$1 AND revoked_at IS NULL',[id])).rowCount).toBe(0);
  expect((await f.db.pool.query('SELECT * FROM submissions')).rows).toEqual(before);
  expect((await f.host.get(f.base+'/groups')).body[0].members.map((m:any)=>m.id)).toEqual([other.who.member_id]);
  expect((await f.host.get(f.base+'/members')).body.every((m:any)=>m.id!==id)).toBe(true);
  await member.agent.get(f.base+'/state').expect(401);
  await other.agent.get(f.base+'/state').expect(200);
  await f.host.patch(endpoint).set('Origin',origin).set('X-CSRF-Token',f.h.csrf).send({teamId:f.teams[0].teamId}).expect(404);
  await remove().expect(404);
 }finally{await f.db.close();}
});
