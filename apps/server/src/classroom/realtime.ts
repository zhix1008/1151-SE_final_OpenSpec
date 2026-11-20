import type pg from 'pg';
import type { Server } from 'socket.io';
import {randomUUID} from 'node:crypto';

export async function publishState(db:pg.PoolClient,session:string,audiences:string[]){
 for(const audience of audiences)await db.query("INSERT INTO outbox(session_id,audience,view_version,event_name,payload) SELECT $1,$2,COALESCE(max(view_version),0)+1,'state.changed',$3::jsonb FROM outbox WHERE session_id=$1 AND audience=$2",[session,audience,JSON.stringify({eventId:randomUUID()})]);
}
export async function publishTeamList(db:pg.PoolClient,session:string){
 const teams=(await db.query('SELECT id FROM teams WHERE session_id=$1 AND retired_at IS NULL',[session])).rows;
 await publishState(db,session,['teacher','projector',...teams.map(t=>'team:'+t.id)]);
}

export async function acquireInstanceLock(pool:pg.Pool){
 const client=await pool.connect();
 const locked=(await client.query('SELECT pg_try_advisory_lock(17420302) AS locked')).rows[0].locked;
 if(!locked){client.release();throw new Error('另一個 Express 命令處理者已啟動');}
 return client;
}
export function startOutbox(io:Server,pool:pg.Pool){
 let busy=false,stopped=false;
 const flush=async()=>{
  if(busy||stopped)return;busy=true;
  try{
   const sockets=[...io.sockets.sockets.values()];
   if(sockets.length){
    const ids=[...new Set(sockets.map(s=>s.data.identity.id))];
    const grants=sockets.flatMap(s=>s.data.teacherLogin?[s.data.teacherLogin]:[]);
    const active=await pool.query(`SELECT id::text,team_id FROM credentials WHERE id=ANY($1::uuid[]) AND revoked_at IS NULL AND expires_at>now()
     UNION ALL SELECT token_hash,NULL::uuid FROM teacher_logins WHERE token_hash=ANY($2::text[]) AND expires_at>now()`,[ids,grants]);
    const valid=new Map(active.rows.map(c=>[c.id,c.team_id]));
    for(const s of sockets){
     const who=s.data.identity;
     if(!valid.has(who.id)||(s.data.teacherLogin&&!valid.has(s.data.teacherLogin))||who.team_id!==valid.get(who.id)){
      s.disconnect(true);
     }
    }
   }
   const rows=(await pool.query('SELECT * FROM outbox WHERE delivered_at IS NULL ORDER BY id LIMIT 100')).rows;
   const newest=new Map<string,typeof rows[number]>();
   for(const row of rows)newest.set(row.session_id+':'+row.audience,row);
   for(const row of newest.values()){
    io.to(row.session_id+':'+row.audience).emit(row.event_name,{eventId:row.payload.eventId,viewVersion:Number(row.view_version)});
   }
   if(rows.length)await pool.query('UPDATE outbox SET delivered_at=now() WHERE id=ANY($1::bigint[])',[rows.map(r=>r.id)]);
  }catch{ /* 保留 outbox；下次輪詢重送，客戶端用版本去重。 */ }
  finally{busy=false;}
 };
 const timer=setInterval(()=>void flush(),100);timer.unref();
 return async()=>{stopped=true;clearInterval(timer);while(busy)await new Promise(r=>setTimeout(r,10));};
}
