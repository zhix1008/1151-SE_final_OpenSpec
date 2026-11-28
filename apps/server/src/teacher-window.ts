import type { Request } from 'express';
import { z } from 'zod';

export function teacherWindowCookies(tab?:unknown){
 if(tab===undefined)return {room:'quiz',login:'quiz_teacher_login'};
 const room='quiz_teacher_'+z.uuid().parse(tab);
 return {room,login:room+'_login'};
}

export function teacherWindow(req:Request){
 const header=req.get('X-Quiz-Teacher-Tab');
 // Native file downloads cannot attach a custom request header.
 if(header===undefined&&req.method==='GET'&&/^\/(?:exports\/[^/]+|sessions\/[^/]+\/teams\/template)$/.test(req.path)){
  return z.uuid().optional().parse(req.query.teacherTab);
 }
 return z.uuid().optional().parse(header);
}

export function teacherLoginToken(req:Request){
 return req.cookies?.[teacherWindowCookies(teacherWindow(req)).login];
}
