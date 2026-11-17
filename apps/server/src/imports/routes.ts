import { Router } from 'express';
import {storeDocument} from './store.js';
import multer from 'multer';
import type pg from 'pg';
import { z } from 'zod';
import { teacher } from '../auth.js';
import { ensure } from '../errors.js';
import { parseDocument,limits,openWorkbook } from './parse.js';
import { uploadFilename } from './filename.js';
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:limits.fileBytes,files:1,fields:5}});
export function importRouter(pool:pg.Pool){
 const router=Router();
 router.post('/sessions/:sessionId/imports/worksheets',upload.single('file'),async(req,res)=>{
  teacher(res,z.uuid().parse(req.params.sessionId));
  ensure(req.file,'INVALID_FILE','請選擇 XLSX 學習單',400);
  const workbook=await openWorkbook(req.file.buffer);
  res.json({sheets:workbook.worksheets.map(sheet=>sheet.name)});
 });
 router.post('/sessions/:sessionId/imports',upload.single('file'),async(req,res)=>{
  const sessionId=z.uuid().parse(req.params.sessionId);teacher(res,sessionId);
  ensure(req.file,'INVALID_FILE','請選擇學習單',400);
  const selected=req.body.sheets ? z.array(z.string()).parse(JSON.parse(req.body.sheets)) : undefined;
  const ranges=req.body.ranges?z.record(z.string(),z.string()).parse(JSON.parse(req.body.ranges)):{};
  const name=uploadFilename(req.file.originalname);
  const parsed=await parseDocument(name,req.file.buffer,selected,ranges);
  const result=await storeDocument(pool,sessionId,name,parsed.format,req.file.buffer,{sheets:selected??parsed.sheets,ranges},parsed);
  res.status(201).json(result);
 });
 router.get('/sessions/:sessionId/imports',async(req,res)=>{
  const sessionId=z.uuid().parse(req.params.sessionId);teacher(res,sessionId);
  const docs=await pool.query('SELECT id,name,format,source,sha256,confirmed,created_at FROM documents WHERE session_id=$1 ORDER BY created_at DESC',[sessionId]);
  const questions=await pool.query('SELECT q.*,g.ordinal AS group_ordinal,k.primary_answer,k.accepted,k.case_sensitive FROM questions q JOIN question_groups g ON g.id=q.group_id LEFT JOIN answer_keys k ON k.question_id=q.id WHERE q.session_id=$1 ORDER BY g.ordinal,q.ordinal',[sessionId]);
  res.json({documents:docs.rows.map(doc=>({...doc,name:doc.format==='google'?doc.name:uploadFilename(doc.name)})),questions:questions.rows.map(q=>({...q,label:String(q.ordinal)}))});
 });
 return router;
}
