import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Router } from 'express';
import type pg from 'pg';
import { z } from 'zod';
import { ensure } from './errors.js';
import { transaction } from './db.js';
import { teacherLoginToken, teacherWindow, teacherWindowCookies } from './teacher-window.js';
import { hashPassword, matchesPassword, usernameSchema } from './teacher-accounts.js';

type Database=pg.Pool|pg.PoolClient;
type Account={id:string;username:string;is_admin:boolean};

export const teacherLoginHash=(token:string)=>createHash('sha256').update(token).digest('hex');
const passwordInput=z.string().min(1).max(1024);
const newPassword=z.string().min(8).max(1024);

async function currentAccount(db:Database,token?:string){
 if(!token)return;
 return (await db.query<Account>(`SELECT a.id,a.username,a.is_admin FROM teacher_logins l
  JOIN teacher_accounts a ON a.id=l.account_id WHERE l.token_hash=$1 AND l.expires_at>now()`,[teacherLoginHash(token)])).rows[0];
}
export async function requireTeacherLogin(db:Database,token?:string,roomOwner?:string|null){
 const account=await currentAccount(db,token);
 ensure(account,'TEACHER_LOGIN_REQUIRED','請先登入老師帳號',401);
 if(roomOwner!==undefined)ensure(roomOwner===account.id||(roomOwner===null&&account.is_admin),'UNAUTHORIZED','請加入自己的教室',401);
 return account;
}
async function requireAdmin(db:Database,token?:string){
 const account=await requireTeacherLogin(db,token);
 ensure(account.is_admin,'FORBIDDEN','只有管理員可以管理其他老師帳號',403);
 return account;
}
function uniqueUsernameError(error:unknown){
 if((error as {code?:string}).code==='23505')ensure(false,'USERNAME_TAKEN','此帳號名稱已被使用',409);
 throw error;
}
export function teacherLoginRouter(pool:pg.Pool){
 const router=Router();
 router.use('/teacher',(_req,res,next)=>{res.set('Cache-Control','no-store');next();});
 router.get('/teacher/access',async(req,res)=>{
  const account=await currentAccount(pool,teacherLoginToken(req));
  res.json({authenticated:Boolean(account),account:account??null});
 });
 router.post('/teacher/login',async(req,res)=>{
  const {username,password}=z.object({username:usernameSchema,password:passwordInput}).parse(req.body);
  const token=randomBytes(32).toString('base64url');
  const oldToken=teacherLoginToken(req);
  await transaction(pool,async db=>{
   const {rows}=await db.query('SELECT id,password_hash FROM teacher_accounts WHERE lower(username)=lower($1) FOR SHARE',[username]);
   ensure(await matchesPassword(password,rows[0]?.password_hash),'WRONG_TEACHER_PASSWORD','老師帳號或密碼錯誤',401);
   await db.query('DELETE FROM teacher_logins WHERE expires_at<=now() OR token_hash=$1',[oldToken?teacherLoginHash(oldToken):null]);
   await db.query("INSERT INTO teacher_logins(token_hash,expires_at,account_id) VALUES($1,now()+interval '12 hours',$2)",[teacherLoginHash(token),rows[0].id]);
  });
  res.cookie(teacherWindowCookies(teacherWindow(req)).login,token,{path:'/',httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'lax',maxAge:12*60*60*1000});
  res.json({authenticated:true});
 });
 router.post('/teacher/logout',async(req,res)=>{
  const token=teacherLoginToken(req);
  if(token)await pool.query('DELETE FROM teacher_logins WHERE token_hash=$1',[teacherLoginHash(token)]);
  const tab=teacherWindow(req),cookies=teacherWindowCookies(tab);
  res.clearCookie(cookies.login,{path:'/'});
  if(tab){res.clearCookie(cookies.room+'_token',{path:'/'});res.clearCookie(cookies.room+'_csrf',{path:'/'});}
  res.json({authenticated:false});
 });
 router.get('/teacher/accounts',async(req,res)=>{
  await requireAdmin(pool,teacherLoginToken(req));
  res.json((await pool.query('SELECT id,username,is_admin FROM teacher_accounts ORDER BY lower(username)')).rows);
 });
 router.post('/teacher/accounts',async(req,res)=>{
  await requireAdmin(pool,teacherLoginToken(req));
  const {username,password}=z.object({username:usernameSchema,password:newPassword}).parse(req.body);
  try{
   const result=await pool.query('INSERT INTO teacher_accounts(id,username,password_hash) VALUES($1,$2,$3) RETURNING id,username,is_admin',[randomUUID(),username,await hashPassword(password)]);
   res.status(201).json(result.rows[0]);
  }catch(error){uniqueUsernameError(error);}
 });
 router.patch('/teacher/accounts/:id',async(req,res)=>{
  const token=teacherLoginToken(req);
  const actor=await requireTeacherLogin(pool,token);
  const target=z.uuid().parse(req.params.id);
  const own=actor.id===target;
  ensure(own||actor.is_admin,'FORBIDDEN','只有管理員可以管理其他老師帳號',403);
  const {username,password,currentPassword}=z.object({username:usernameSchema,password:newPassword.optional(),currentPassword:passwordInput.optional()}).parse(req.body);
  try{
   const updated=await transaction(pool,async db=>{
    const row=(await db.query('SELECT password_hash FROM teacher_accounts WHERE id=$1 FOR UPDATE',[target])).rows[0];
    ensure(row,'NOT_FOUND','找不到老師帳號',404);
    if(own)ensure(currentPassword&&await matchesPassword(currentPassword,row.password_hash),'WRONG_TEACHER_PASSWORD','目前密碼錯誤',403);
    const encoded=password?await hashPassword(password):row.password_hash;
    const account=await db.query('UPDATE teacher_accounts SET username=$2,password_hash=$3 WHERE id=$1 RETURNING id,username,is_admin',[target,username,encoded]);
    if(password)await db.query('DELETE FROM teacher_logins WHERE account_id=$1 AND token_hash<>$2',[target,teacherLoginHash(token)]);
    return account.rows[0];
   });
   res.json(updated);
  }catch(error){uniqueUsernameError(error);}
 });
 return router;
}
