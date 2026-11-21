import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import type pg from 'pg';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import { teacher,transaction } from '../auth.js';
import { ensure } from '../errors.js';
import { bounds,limits,type Locator } from './parse.js';
import { xlsxPromptTargets,googlePromptTargets } from './prompt-targets.js';
import { publishState } from '../classroom/realtime.js';

async function notifyClassroom(c:pg.PoolClient,sessionId:string){
 const teams=(await c.query('SELECT id FROM teams WHERE session_id=$1 AND retired_at IS NULL',[sessionId])).rows;
 await publishState(c,sessionId,['teacher','projector',...teams.map(t=>'team:'+t.id)]);
}

const interval={start:z.number().int().nonnegative(),end:z.number().int().positive()};
const locator=z.union([z.object({kind:z.literal('text'),...interval}),z.object({kind:z.literal('cell'),sheet:z.string().min(1),address:z.string().regex(/^[A-Z]{1,3}[1-9]\d*$/),start:interval.start.optional(),end:interval.end.optional(),promptAddress:z.string().regex(/^[A-Z]{1,3}[1-9]\d*$/).optional()})]);
const question=z.object({id:z.uuid(),label:z.string().trim().min(1).max(40),prompt:z.string().max(5000).default(''),locator,groupKey:z.string().min(1).max(100)});
const answerKey=z.object({questionId:z.uuid(),primaryAnswer:z.string().trim().min(1).max(2000).nullable(),accepted:z.array(z.string().trim().min(1).max(2000)).max(30).default([]),caseSensitive:z.boolean().default(false)});
async function saveKeys(c:pg.PoolClient,sessionId:string,keys:z.infer<typeof answerKey>[],cooldownSeconds:number,cooldownMaxSeconds:number){
 ensure(cooldownMaxSeconds>=cooldownSeconds,'INVALID_COOLDOWN','冷卻上限不得小於基本秒數',400);
 ensure(new Set(keys.map(k=>k.questionId)).size===keys.length,'INVALID_KEYS','答案設定重複',400);
 for(const k of keys){
  ensure((await c.query('SELECT 1 FROM questions WHERE id=$1 AND session_id=$2',[k.questionId,sessionId])).rowCount,'INVALID_KEYS','題目不屬於本活動',400);
  ensure(k.primaryAnswer!==null||k.accepted.length===0,'INVALID_KEYS','可接受寫法須搭配主要答案',400);
  await c.query('DELETE FROM answer_keys WHERE question_id=$1',[k.questionId]);
  if(k.primaryAnswer!==null)await c.query('INSERT INTO answer_keys VALUES($1,$2,$3,$4)',[k.questionId,k.primaryAnswer,JSON.stringify(k.accepted),k.caseSensitive]);
 }
 await c.query('UPDATE sessions SET cooldown_seconds=$2,cooldown_max_seconds=$3,version=version+1 WHERE id=$1',[sessionId,cooldownSeconds,cooldownMaxSeconds]);
}
async function prepared(c:pg.PoolClient,sessionId:string){
 const row=(await c.query('SELECT * FROM sessions WHERE id=$1 FOR UPDATE',[sessionId])).rows[0];
 ensure(row?.status==='PREPARED','SESSION_FROZEN','活動開始後設定已凍結');return row;
}
async function activeDocument(c:pg.PoolClient,sessionId:string,documentId:string){
 const doc=(await c.query('SELECT * FROM documents WHERE session_id=$1 ORDER BY created_at DESC,id DESC LIMIT 1',[sessionId])).rows[0];
 ensure(doc&&doc.id===documentId,'DOCUMENT_CONFLICT','請使用最新匯入版本');return doc;
}
export async function validateMapping(doc:any,questions:{id:string;locator:Locator;groupKey:string;prompt?:string}[]){
 ensure(questions.length>0&&questions.length<=limits.questions,'INVALID_MAPPING','請設定 1～200 個小題',400);
 ensure(new Set(questions.map(q=>q.id)).size===questions.length,'INVALID_MAPPING','小題識別碼重複',400);
 const workbook=new ExcelJS.Workbook();if(doc.format==='xlsx')await workbook.xlsx.load(doc.original);
 const google=doc.format==='google'?JSON.parse(doc.original.toString()):undefined;
 const used=new Map<string,{start:number;end:number}[]>(),closed=new Set<string>();let previousGroup='';
 let previousPosition:number[]=[];
 for(const q of questions){
  if(q.groupKey!==previousGroup){ensure(!closed.has(q.groupKey),'INVALID_GROUP','題組必須由連續小題組成',400);if(previousGroup)closed.add(previousGroup);previousGroup=q.groupKey;}
  const loc=q.locator;let key='text',text='',position:number[]=[];
  if(loc.kind==='text'){
   ensure(['txt','md'].includes(doc.format),'INVALID_MAPPING','來源不支援文字區間',400);text=new TextDecoder('utf-8',{fatal:true}).decode(doc.original);position=[0,loc.start];
  }else{
   ensure(['xlsx','google'].includes(doc.format),'INVALID_MAPPING','來源不支援儲存格',400);
   const m=/^([A-Z]+)(\d+)$/.exec(loc.address)!,row=Number(m[2]),col=[...m[1]].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0);
   ensure(row<=1048576&&col<=16384,'INVALID_MAPPING','儲存格超出範圍',400);
   key=loc.sheet+'!'+loc.address;
   if(doc.format==='xlsx'){
    const sheet=workbook.getWorksheet(loc.sheet);ensure(sheet,'INVALID_MAPPING','工作表不存在',400);
    const names:string[]=doc.source.sheets??workbook.worksheets.map(s=>s.name);
    ensure(names.includes(loc.sheet),'INVALID_MAPPING','不在所選工作表中',400);
    const range=doc.source.ranges?.[loc.sheet];
    if(typeof range==='string'){
     const {r1,c1,r2,c2}=bounds(range);
     ensure(row>=r1&&row<=r2&&col>=c1&&col<=c2,'INVALID_MAPPING','位置超出匯入範圍',400);
    }
    const cell=sheet.getCell(loc.address);ensure(cell.master.address===loc.address&&cell.type!==ExcelJS.ValueType.Formula,'INVALID_MAPPING','請選擇合併區左上角且不含公式的位置',400);
    text=cell.value==null?'':cell.text;position=[names.indexOf(loc.sheet),row,col,loc.start??0];
   }else{
    const sheet=google.sheets.find((s:any)=>s.properties.title===loc.sheet);ensure(sheet,'INVALID_MAPPING','工作表不存在',400);
    const selection=doc.source.selections.find((s:any)=>s.sheetId===sheet.properties.sheetId);
    ensure(selection,'INVALID_MAPPING','工作表不在匯入範圍',400);
    const bounds=/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(selection.range)!;
    const column=(s:string)=>[...s].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0);
    ensure(row>=Number(bounds[2])&&row<=Number(bounds[4])&&col>=column(bounds[1])&&col<=column(bounds[3]),'INVALID_MAPPING','位置超出已保存快照範圍',400);
    for(const merge of sheet.merges??[])if(row>merge.startRowIndex&&row<=merge.endRowIndex&&col>merge.startColumnIndex&&col<=merge.endColumnIndex)ensure(row===merge.startRowIndex+1&&col===merge.startColumnIndex+1,'INVALID_MAPPING','請選擇合併區左上角',400);
    let cell:any={};for(const grid of sheet.data??[]){const value=grid.rowData?.[row-1-(grid.startRow??0)]?.values?.[col-1-(grid.startColumn??0)];if(value)cell=value;}
    ensure(!cell.userEnteredValue?.formulaValue,'INVALID_MAPPING','不得回填公式格',400);
    text=String(cell.userEnteredValue?.stringValue??cell.userEnteredValue?.numberValue??cell.userEnteredValue?.boolValue??'');position=[google.sheets.indexOf(sheet),row,col,loc.start??0];
   }
  }
  const span=loc.kind==='text'||loc.start!==undefined||loc.end!==undefined;
  ensure(!span||(loc.start!==undefined&&loc.end!==undefined&&loc.start<loc.end&&loc.end<=text.length),'INVALID_MAPPING','替換區間無效',400);
  const start=span?loc.start!:0,end=span?loc.end!:Number.MAX_SAFE_INTEGER;
  ensure(!(used.get(key)??[]).some(x=>start<x.end&&end>x.start),'INVALID_MAPPING','回填位置重複或重疊',400);
  used.set(key,[...(used.get(key)??[]),{start,end}]);
  const difference=position.map((n,i)=>n-(previousPosition[i]??-1)).find(n=>n!==0)??0;
  ensure(difference>=0,'INVALID_GROUP','小題須保持原稿順序',400);previousPosition=position;
 }
 if(doc.format==='xlsx')xlsxPromptTargets(workbook,questions,doc.source);
 if(doc.format==='google')googlePromptTargets(google,questions,doc.source);
}
export function preparationRouter(pool:pg.Pool){
 const router=Router();
 router.put('/sessions/:sessionId/mapping',async(req,res)=>{
  const sessionId=z.uuid().parse(req.params.sessionId);teacher(res,sessionId);
  const body=z.object({documentId:z.uuid(),questions:z.array(question).max(200),keys:z.array(answerKey).max(200).optional(),cooldownSeconds:z.number().int().min(5).max(10).optional(),cooldownMaxSeconds:z.number().int().min(5).max(10).optional(),confirm:z.boolean().default(false)}).parse(req.body);
  await transaction(pool,async c=>{
   const session=await prepared(c,sessionId);const doc=await activeDocument(c,sessionId,body.documentId);
   if(body.questions.length||body.confirm)await validateMapping(doc,body.questions);
   const keys=(await c.query('SELECT k.* FROM answer_keys k JOIN questions q ON q.id=k.question_id WHERE q.session_id=$1',[sessionId])).rows;
   await c.query('DELETE FROM answer_keys WHERE question_id IN (SELECT id FROM questions WHERE session_id=$1)',[sessionId]);
   await c.query('DELETE FROM questions WHERE session_id=$1',[sessionId]);await c.query('DELETE FROM question_groups WHERE session_id=$1',[sessionId]);
   const groups=new Map<string,string>(),order=new Map<string,number>();
   for(const q of body.questions){
    let group=groups.get(q.groupKey);if(!group){group=randomUUID();groups.set(q.groupKey,group);await c.query('INSERT INTO question_groups VALUES($1,$2,$3,$4,$5)',[group,sessionId,doc.id,groups.size,String(groups.size)]);}
    const ordinal=(order.get(group)??0)+1;order.set(group,ordinal);
    await c.query('INSERT INTO questions VALUES($1,$2,$3,$4,$5,$6,$7)',[q.id,sessionId,group,ordinal,String(ordinal),q.prompt,q.locator]);
    const k=keys.find(k=>k.question_id===q.id);if(k)await c.query('INSERT INTO answer_keys VALUES($1,$2,$3,$4)',[q.id,k.primary_answer,JSON.stringify(k.accepted),k.case_sensitive]);
   }
   if(body.keys||body.cooldownSeconds!==undefined||body.cooldownMaxSeconds!==undefined)await saveKeys(c,sessionId,body.keys??[],body.cooldownSeconds??session.cooldown_seconds,body.cooldownMaxSeconds??Math.max(session.cooldown_max_seconds,body.cooldownSeconds??session.cooldown_seconds));
   await c.query('UPDATE documents SET confirmed=$2 WHERE id=$1',[doc.id,body.confirm]);await c.query('UPDATE sessions SET version=version+1 WHERE id=$1',[sessionId]);
  });res.json({saved:true,confirmed:body.confirm});
 });
 router.post('/sessions/:sessionId/confirm',async(req,res)=>{
  const sessionId=z.uuid().parse(req.params.sessionId);teacher(res,sessionId);
  const {documentId}=z.object({documentId:z.uuid()}).parse(req.body);
  await transaction(pool,async c=>{
   await prepared(c,sessionId);const doc=await activeDocument(c,sessionId,documentId);
   const questions=(await c.query('SELECT q.id,q.prompt,q.locator,q.group_id AS "groupKey" FROM questions q JOIN question_groups g ON q.group_id=g.id WHERE q.session_id=$1 ORDER BY g.ordinal,q.ordinal',[sessionId])).rows;
   await validateMapping(doc,questions);await c.query('UPDATE documents SET confirmed=true WHERE id=$1',[documentId]);
  });res.json({confirmed:true});
 });
 router.put('/sessions/:sessionId/answer-keys',async(req,res)=>{
  const sessionId=z.uuid().parse(req.params.sessionId);teacher(res,sessionId);
  const {keys,cooldownSeconds,cooldownMaxSeconds}=z.object({keys:z.array(answerKey).max(200),cooldownSeconds:z.number().int().min(5).max(10).optional(),cooldownMaxSeconds:z.number().int().min(5).max(10).optional()}).parse(req.body);
  await transaction(pool,async c=>{
   const session=await prepared(c,sessionId);
   await saveKeys(c,sessionId,keys,cooldownSeconds??session.cooldown_seconds,cooldownMaxSeconds??Math.max(session.cooldown_max_seconds,cooldownSeconds??session.cooldown_seconds));
  });res.json({saved:true});
 });
 router.post('/sessions/:sessionId/activate',async(req,res)=>{
  const sessionId=z.uuid().parse(req.params.sessionId);teacher(res,sessionId);
  await transaction(pool,async c=>{
   await prepared(c,sessionId);
   const documents=(await c.query('SELECT DISTINCT d.id,d.confirmed FROM question_groups g JOIN documents d ON d.id=g.document_id WHERE g.session_id=$1',[sessionId])).rows;
   ensure(documents.length===1&&documents[0].confirmed,'PREVIEW_REQUIRED','請先確認題組及回填位置');
   const groups=(await c.query('SELECT id FROM question_groups WHERE session_id=$1 ORDER BY ordinal',[sessionId])).rows;
   await c.query('UPDATE questions SET label=ordinal::text WHERE session_id=$1',[sessionId]);
   await c.query('UPDATE question_groups SET label=ordinal::text WHERE session_id=$1',[sessionId]);
   for(const g of groups)await c.query('INSERT INTO rounds(id,session_id,group_id) VALUES($1,$2,$3)',[randomUUID(),sessionId,g.id]);
   await c.query("UPDATE sessions SET status='ACTIVE',version=version+1 WHERE id=$1",[sessionId]);
   await notifyClassroom(c,sessionId);
  });res.json({status:'ACTIVE'});
 });
 router.post('/sessions/:sessionId/return-to-preparation',async(req,res)=>{
  const sessionId=z.uuid().parse(req.params.sessionId);teacher(res,sessionId);
  const {expectedVersion}=z.object({expectedVersion:z.number().int().nonnegative()}).parse(req.body);
  await transaction(pool,async c=>{
   const session=(await c.query('SELECT * FROM sessions WHERE id=$1 FOR UPDATE',[sessionId])).rows[0];
   ensure(session?.status==='ACTIVE','NOT_ACTIVE','目前不在活動控制台');
   ensure(session.version===expectedVersion,'VERSION_CONFLICT','教室狀態已更新，請重新取得狀態');
   const started=await c.query("SELECT 1 FROM rounds WHERE session_id=$1 AND (opened_at IS NOT NULL OR status<>'PREPARED') LIMIT 1",[sessionId]);
   ensure(!started.rowCount,'ACTIVITY_STARTED','已開放過搶答，無法返回準備頁');
   await c.query('DELETE FROM rounds WHERE session_id=$1',[sessionId]);
   await c.query("UPDATE sessions SET status='PREPARED',version=version+1 WHERE id=$1",[sessionId]);
   await notifyClassroom(c,sessionId);
  });res.json({status:'PREPARED'});
 });return router;
}
