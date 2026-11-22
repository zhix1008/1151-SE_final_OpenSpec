import {Router} from 'express';
import {rateLimit} from 'express-rate-limit';
import {z} from 'zod';
import type pg from 'pg';
import {teacher} from '../auth.js';
import {ensure} from '../errors.js';
import {aiQuestion,aiSettings,generateAnswers} from './answers.js';

export function aiRouter(pool:pg.Pool){
 const router=Router(),running=new Set<string>();
 const limit=rateLimit({windowMs:60000,limit:12,keyGenerator:(_req,res)=>res.locals.identity.teacher_account_id,standardHeaders:true,legacyHeaders:false,message:{code:'AI_RATE_LIMIT',message:'AI 請求過於頻繁，請稍後重試'}});
 router.get('/sessions/:sessionId/ai-settings',(req,res)=>{teacher(res,z.uuid().parse(req.params.sessionId));res.json(aiSettings());});
 router.post('/sessions/:sessionId/ai-answers',(req,res,next)=>{teacher(res,z.uuid().parse(req.params.sessionId));next();},limit,async(req,res)=>{
  const sessionId=z.uuid().parse(req.params.sessionId);
  const body=z.object({documentId:z.uuid(),context:z.string().trim().max(4000).default(''),questions:z.array(aiQuestion).min(1).max(20)}).parse(req.body);
  ensure(new Set(body.questions.map(q=>q.id)).size===body.questions.length,'INVALID_INPUT','題號不可重複',400);
  ensure(body.context.length+body.questions.reduce((sum,q)=>sum+q.prompt.length,0)<=30000,'AI_INPUT_TOO_LARGE','這批題目過長，請縮短題目或背景說明',400);
  async function verify(){
   const {rows}=await pool.query('SELECT s.status,(SELECT d.id FROM documents d WHERE d.session_id=s.id ORDER BY d.created_at DESC,d.id DESC LIMIT 1) AS document_id FROM sessions s WHERE s.id=$1',[sessionId]);
   ensure(rows[0]?.status==='PREPARED','SESSION_FROZEN','活動開始後不能產生標準答案');
   ensure(rows[0].document_id===body.documentId,'DOCUMENT_CONFLICT','學習單已變更，請重新產生建議');
  }
  await verify();
  ensure(!running.has(sessionId),'AI_BUSY','此教室正在產生 AI 建議，請等待完成',409);
  running.add(sessionId);
  try{const result=await generateAnswers(body.questions,body.context);await verify();res.json(result);}
  finally{running.delete(sessionId);}
 });
 return router;
}
