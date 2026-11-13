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
export async function initializeTeacherAccount(db:pg.PoolClient){
 const password=process.env.TEACHER_PASSWORD;
 if(!password||(await db.query('SELECT 1 FROM teacher_accounts LIMIT 1')).rowCount)return;
 const username=usernameSchema.parse(process.env.TEACHER_USERNAME||'teacher');
 await db.query('INSERT INTO teacher_accounts(id,username,password_hash,is_admin) VALUES($1,$2,$3,true)',
  [randomUUID(),username,await hashPassword(password)]);
}
