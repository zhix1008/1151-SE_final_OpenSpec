import {randomUUID,createHash} from 'node:crypto';
import {Router} from 'express';
import multer from 'multer';
import type pg from 'pg';
import {teacher} from '../auth.js';
import {transaction} from '../db.js';
import {ensure} from '../errors.js';
import {z} from 'zod';
import {issueCode} from './management.js';
import {publishState} from './realtime.js';
import {parseRoster,rosterTemplate} from './roster-workbook.js';
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:2*1024*1024,files:1,fields:2}});
export function rosterImport(pool:pg.Pool){
 const router=Router();
 router.get('/sessions/:sessionId/teams/template',async(req,res)=>{
  teacher(res,z.uuid().parse(req.params.sessionId));
  res.set('Cache-Control','no-store').set('Content-Type','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').set('Content-Disposition',"attachment; filename=group-template.xlsx; filename*=UTF-8''%E5%88%86%E7%B5%84%E5%8C%AF%E5%85%A5%E7%AF%84%E6%9C%AC.xlsx").send(await rosterTemplate());
 });
 router.post('/sessions/:sessionId/teams/imports',upload.single('file'),async(req,res)=>{
  const session=z.uuid().parse(req.params.sessionId);teacher(res,session);
  const {mode,previewHash}=z.object({mode:z.enum(['preview','commit']),previewHash:z.string().optional()}).parse(req.body);
  ensure(req.file&&/\.xlsx$/i.test(req.file.originalname),'INVALID_ROSTER','請選擇 .xlsx 分組名單',400);
  const parsed=await parseRoster(req.file.buffer);
  const result=await transaction(pool,async db=>{
   const room=(await db.query('SELECT status FROM sessions WHERE id=$1 FOR UPDATE',[session])).rows[0];
   ensure(room,'NOT_FOUND','教室不存在',404);ensure(room.status!=='COMPLETED','SESSION_FROZEN','活動已完成，無法匯入分組',409);
   const existing=(await db.query('SELECT id,name,retired_at FROM teams WHERE session_id=$1 ORDER BY id',[session])).rows;
   const members=(await db.query('SELECT team_id,name FROM members WHERE session_id=$1 AND removed_at IS NULL',[session])).rows;
   const groups=parsed.groups.map(group=>{
    const team=existing.find(t=>t.name===group.name);
    ensure(!team?.retired_at,'ROSTER_CONFLICT','「'+group.name+'」是已刪除組別的名稱，請改用其他組名',409);
    const students=group.students.map(name=>({name,exists:members.some(m=>m.team_id===team?.id&&m.name===name)}));
    return {name:group.name,teamId:team?.id??null,students};
   });
   const summary={groups,newTeams:groups.filter(g=>!g.teamId).length,newStudents:groups.flatMap(g=>g.students).filter(s=>!s.exists).length,skippedStudents:groups.flatMap(g=>g.students).filter(s=>s.exists).length+parsed.duplicateRows};
   const digest=createHash('sha256').update(JSON.stringify(summary)).digest('hex');
   if(mode==='preview')return {...summary,previewHash:digest};
   ensure(previewHash===digest,'ROSTER_CHANGED','分組名單已更新，請重新預覽後再匯入',409);
   for(const group of groups){
    const team=group.teamId??randomUUID();
    if(!group.teamId){await db.query('INSERT INTO teams(id,session_id,name) VALUES($1,$2,$3)',[team,session,group.name]);await issueCode(db,session,'student',team);}
    for(const student of group.students)if(!student.exists)await db.query('INSERT INTO members(id,session_id,team_id,name,roster_imported) VALUES($1,$2,$3,$4,true)',[randomUUID(),session,team,student.name]);
   }
   await publishState(db,session,['teacher','projector']);
   return {...summary,imported:true};
  });res.json(result);
 });return router;
}
