import { randomBytes,createHash } from 'node:crypto';
import { Router } from 'express';
import type pg from 'pg';
import type { Credentials } from 'google-auth-library';
import { CodeChallengeMethod } from 'google-auth-library';
import { z } from 'zod';
import { hash,requireIdentity,teacher,type Identity } from '../auth.js';
import { ensure } from '../errors.js';
import { encrypt,decrypt } from './crypto.js';
import { driveMetadataScope,googleProvider,oauthClient,type GoogleProvider } from './provider.js';
import { parseGoogleSnapshot,usedRange } from './snapshot.js';
import { readAuthorizedSheet,withGoogleConnection } from './read.js';
import { revokeConnection } from './revoke.js';
import { storeDocument } from '../imports/store.js';
import { limits } from '../imports/parse.js';
import { googleExportRouter } from './exports.js';
import { requireTeacherLogin } from '../teacher-login.js';
import { teacherWindow, teacherWindowCookies } from '../teacher-window.js';

export function googleRouter(pool:pg.Pool,provider:GoogleProvider=googleProvider){
 const router=Router();
 router.get('/google/callback',async(req,res)=>{
  res.set('Cache-Control','no-store');res.set('Referrer-Policy','no-referrer');
  const state=z.string().min(20).max(200).parse(req.query.state);
  const stateCookie='google_browser_'+hash(state);
  const cookieName=req.cookies?.[stateCookie]?stateCookie:'google_browser';
  const browser=req.cookies?.[cookieName];
  ensure(typeof browser==='string','OAUTH_STATE_INVALID','授權已失效，請重新開始',400);
  const saved=(await pool.query('DELETE FROM google_oauth_states WHERE state_hash=$1 AND browser_hash=$2 AND expires_at>now() RETURNING *',[hash(state),hash(browser)])).rows[0];
  ensure(saved,'OAUTH_STATE_INVALID','授權已失效或已使用',400);
  const credential=await pool.query('SELECT teacher_account_id FROM credentials WHERE id=$1 AND revoked_at IS NULL AND expires_at>now()',[saved.actor_id]);
  ensure(credential.rowCount,'UNAUTHORIZED','主持憑證已失效',401);
  const tab=browser.includes('.')?browser.split('.')[0]:undefined;
  await requireTeacherLogin(pool,req.cookies?.[teacherWindowCookies(tab).login],credential.rows[0].teacher_account_id);
  res.clearCookie(cookieName,{path:'/api/google/callback'});
  const returnUrl=(process.env.APP_ORIGIN??'http://localhost:5173')+'/?google=';
  if(req.query.error && saved.purpose==='import'){
   res.redirect(returnUrl+'import-denied');return;
  }
  ensure(!req.query.error,'GOOGLE_AUTH_DENIED','未授權 Google，原學習單保持不變',400);
  const code=z.string().min(1).max(4096).parse(req.query.code);
  const tokens=await provider.exchange(code,decrypt<string>(saved.verifier,saved.session_id));
  ensure(tokens.access_token,'GOOGLE_AUTH_FAILED','Google 未提供存取權限',502);
  await pool.query('INSERT INTO google_connections(session_id,encrypted_tokens) VALUES($1,$2) ON CONFLICT(session_id) DO UPDATE SET encrypted_tokens=$2,updated_at=now()',[saved.session_id,encrypt(tokens,saved.session_id)]);
  res.redirect(returnUrl+(saved.purpose==='import'?'import':'connected'));
 });
 router.use('/google',requireIdentity(pool));
 router.use(googleExportRouter(pool,provider));
 router.get('/google/permissions',async(_req,res)=>{
  const who=res.locals.identity as Identity;
  teacher(res,who.session_id);
  const row=(await pool.query('SELECT encrypted_tokens FROM google_connections WHERE session_id=$1',[who.session_id])).rows[0];
  const scopes=new Set(row?decrypt<Credentials>(row.encrypted_tokens,who.session_id).scope?.split(' '):[]);
  res.set('Cache-Control','no-store').json({
   browse:scopes.has(driveMetadataScope),
   read:scopes.has('https://www.googleapis.com/auth/spreadsheets.readonly')||scopes.has('https://www.googleapis.com/auth/spreadsheets'),
   write:scopes.has('https://www.googleapis.com/auth/spreadsheets'),
   create:scopes.has('https://www.googleapis.com/auth/drive.file'),
  });
 });
 router.post('/google/authorize',async(req,res)=>{
  const who=res.locals.identity as Identity;teacher(res,who.session_id);
  const {purpose}=z.object({purpose:z.enum(['import','export']).default('import')}).parse(req.body);
  const tab=teacherWindow(req);
  const state=randomBytes(32).toString('base64url'),browser=(tab?tab+'.':'')+randomBytes(32).toString('base64url'),verifier=randomBytes(32).toString('base64url');
  const client=oauthClient(),encrypted=encrypt(verifier,who.session_id);
  await pool.query('DELETE FROM google_oauth_states WHERE expires_at<=now()');
  await pool.query("INSERT INTO google_oauth_states VALUES($1,$2,$3,$4,$5,$6,now()+interval '10 minutes')",[hash(state),who.session_id,who.id,hash(browser),encrypted,purpose]);
  res.cookie('google_browser_'+hash(state),browser,{httpOnly:true,sameSite:'lax',secure:process.env.NODE_ENV==='production',path:'/api/google/callback',maxAge:600000});
  res.set('Cache-Control','no-store');
  res.json({url:client.generateAuthUrl({access_type:'offline',prompt:'consent',include_granted_scopes:true,state,code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:CodeChallengeMethod.S256,scope:purpose==='import'?['https://www.googleapis.com/auth/spreadsheets.readonly',driveMetadataScope]:['https://www.googleapis.com/auth/spreadsheets','https://www.googleapis.com/auth/drive.file']})});
 });
 router.post('/google/revoke',async(_req,res)=>{
  const who=res.locals.identity as Identity;teacher(res,who.session_id);
  await revokeConnection(pool,who.session_id,provider);
  res.json({revoked:true});
 });
 const spreadsheet=z.string().regex(/^[a-zA-Z0-9_-]{10,200}$/);
 router.post('/google/spreadsheets',async(req,res)=>{
  const who=res.locals.identity as Identity;teacher(res,who.session_id);
  const search=z.object({query:z.string().trim().max(200).optional(),pageToken:z.string().min(1).max(4096).optional()}).parse(req.body);
  const {files,nextPageToken}=await withGoogleConnection(pool,who.session_id,tokens=>{
   ensure(tokens.scope?.split(' ').includes(driveMetadataScope),'GOOGLE_DRIVE_SCOPE_REQUIRED','請授權 Google 讀取 Drive 檔案清單',403);
   return provider.listSpreadsheets(tokens,search);
  });
  res.set('Cache-Control','no-store').json({files,nextPageToken});
 });
 router.post('/google/worksheets',async(req,res)=>{
  const who=res.locals.identity as Identity;teacher(res,who.session_id);
  const {spreadsheetId}=z.object({spreadsheetId:spreadsheet}).parse(req.body);
  const snapshot=await readAuthorizedSheet(pool,who.session_id,spreadsheetId,undefined,provider);
  res.json({sheets:(snapshot.sheets??[]).map((s:any)=>s.properties)});
 });
 router.post('/google/import',async(req,res)=>{
  const who=res.locals.identity as Identity;teacher(res,who.session_id);
  const range=z.string().trim().regex(/^(?:[A-Z]{1,3}[1-9]\d*:[A-Z]{1,3}[1-9]\d*)?$/).optional();
  const {spreadsheetId,selections}=z.object({spreadsheetId:spreadsheet,selections:z.array(z.object({sheetId:z.number().int().nonnegative(),title:z.string().min(1).max(100),range})).min(1).max(20)}).parse(req.body);
  ensure(new Set(selections.map(s=>s.sheetId)).size===selections.length,'INVALID_SHEET','每個工作表請選擇一個範圍',400);
  const ranges=selections.map(s=>"'"+s.title.replaceAll("'","''")+"'"+(s.range?'!'+s.range:''));
  const data={snapshot:await readAuthorizedSheet(pool,who.session_id,spreadsheetId,ranges,provider)};
  const buffer=Buffer.from(JSON.stringify(data.snapshot));
  ensure(buffer.length<=limits.expandedBytes,'TOO_LARGE','Google 快照超過 50 MiB',413);
  const resolved=selections.map(selection=>{
   const sheet=data.snapshot.sheets?.find((s:any)=>s.properties.sheetId===selection.sheetId&&s.properties.title===selection.title);
   ensure(sheet,'INVALID_SHEET','工作表名稱已變更，請重新選擇',400);
   return {...selection,range:selection.range||usedRange(sheet)};
  });
  const parsed=parseGoogleSnapshot(data.snapshot,resolved);
  const result=await storeDocument(pool,who.session_id,data.snapshot.properties?.title??'Google Sheets','google',buffer,{spreadsheetId,selections:resolved,ranges},parsed);
  res.status(201).json(result);
 });
 return router;
}
