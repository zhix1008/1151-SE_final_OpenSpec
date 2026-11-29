import { randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type pg from 'pg';
import { z } from 'zod';

export const usernameSchema=z.string().trim().min(1).max(64).regex(/^\S+$/u);
const derive=promisify(scrypt);

export async function hashPassword(password:string){
 const salt=randomBytes(16).toString('hex');
 const key=await derive(password,salt,64) as Buffer;
 return salt+':'+key.toString('hex');
}
export async function matchesPassword(password:string,stored?:string){
 const [salt,hash]=stored?.split(':')??['0'.repeat(32),'0'.repeat(128)];
 const candidate=await derive(password,salt,64) as Buffer;
 return timingSafeEqual(candidate,Buffer.from(hash,'hex'))&&Boolean(stored);
}
export async function syncTeacherPassword(db:pg.PoolClient, resetExisting=false){
 const password=process.env.TEACHER_PASSWORD;
 if(!password){
  if(resetExisting)throw new Error('請先設定 TEACHER_PASSWORD');
  return;
 }
 if(password.length>1024)throw new Error('TEACHER_PASSWORD 超過登入欄位的 1024 字元上限');
 const username=usernameSchema.parse(process.env.TEACHER_USERNAME||'teacher');
 // Serialize first-time setup with concurrent migrations and server starts.
 await db.query('SELECT pg_advisory_xact_lock(17420301)');
 const {rows:[admin]}=await db.query<{id:string;password_hash:string;env_password_hash:string|null}>(`
  SELECT id,password_hash,env_password_hash FROM teacher_accounts
  WHERE is_admin AND (env_password_hash IS NOT NULL OR lower(username)=lower($1))
  ORDER BY env_password_hash IS NULL LIMIT 1 FOR UPDATE`,[username]);
 if(!admin){
  if((await db.query('SELECT 1 FROM teacher_accounts LIMIT 1')).rowCount){
   if(resetExisting)throw new Error('請將 TEACHER_USERNAME 設為現有管理員的帳號名稱');
   return;
  }
  const encoded=await hashPassword(password);
  await db.query('INSERT INTO teacher_accounts(id,username,password_hash,env_password_hash,is_admin) VALUES($1,$2,$3,$3,true)',
   [randomUUID(),username,encoded]);
  return;
 }
 if(!resetExisting&&admin.env_password_hash&&await matchesPassword(password,admin.env_password_hash))return;
 const matchesLogin=await matchesPassword(password,admin.password_hash);
 const encoded=matchesLogin?admin.password_hash:await hashPassword(password);
 // On upgrade the previous env value is unknown. Preserve web password changes
 // until an explicit reset or a subsequent change to the recorded env value.
 if(matchesLogin||(!admin.env_password_hash&&!resetExisting)){
  await db.query('UPDATE teacher_accounts SET env_password_hash=$2 WHERE id=$1',[admin.id,encoded]);
  return;
 }
 await db.query('UPDATE teacher_accounts SET password_hash=$2,env_password_hash=$2 WHERE id=$1',[admin.id,encoded]);
 await db.query('DELETE FROM teacher_logins WHERE account_id=$1',[admin.id]);
}
