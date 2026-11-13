import { randomUUID as id } from 'node:crypto';
import { beforeEach, afterEach, it, expect } from 'vitest';
import { testDatabase } from '../helpers/database.js';
let db: Awaited<ReturnType<typeof testDatabase>>;
beforeEach(async()=>{ db=await testDatabase(); });
afterEach(async()=>{ await db.close(); });
async function fixture() {
 const s=id(), t=id(), m=id(), d=id(), g=id(), q=id(), r=id();
 await db.pool.query("INSERT INTO sessions(id,title) VALUES($1,'測試')",[s]);
 await db.pool.query("INSERT INTO teams VALUES($1,$2,'A')",[t,s]);
 await db.pool.query("INSERT INTO members VALUES($1,$2,$3,'甲')",[m,s,t]);
 await db.pool.query("INSERT INTO documents(id,session_id,name,format,original,sha256) VALUES($1,$2,'a.txt','txt',$3,'hash')",[d,s,Buffer.from('___')]);
 await db.pool.query("INSERT INTO question_groups VALUES($1,$2,$3,1,'1')",[g,s,d]);
 await db.pool.query("INSERT INTO questions VALUES($1,$2,$3,1,'1','',$4)",[q,s,g,{start:0,end:3}]);
 await db.pool.query("INSERT INTO rounds(id,session_id,group_id,status) VALUES($1,$2,$3,'OPEN')",[r,s,g]);
 return {s,t,m,d,g,q,r};
}
it('外鍵拒絕跨教室成員，撤銷憑證可保存',async()=>{
 const f=await fixture(), s2=id();
 await db.pool.query("INSERT INTO sessions(id,title) VALUES($1,'另一堂')",[s2]);
 await expect(db.pool.query("INSERT INTO members VALUES($1,$2,$3,'越界')",[id(),s2,f.t])).rejects.toMatchObject({code:'23503'});
 const c=id();
 await db.pool.query("INSERT INTO credentials(id,session_id,role,token_hash,csrf_hash,expires_at) VALUES($1,$2,'teacher','hash','csrf',now()+interval '1 day')",[c,f.s]);
 await db.pool.query("UPDATE credentials SET revoked_at=now() WHERE id=$1",[c]);
 expect((await db.pool.query('SELECT revoked_at FROM credentials WHERE id=$1',[c])).rows[0].revoked_at).not.toBeNull();
});
it('同組同回合併發只能建立一份提交，結果唯一',async()=>{
 const f=await fixture();
 const insert=(rank:number)=>db.pool.query("INSERT INTO submissions(id,session_id,round_id,group_id,team_id,member_id,request_id,received_at,receipt_sequence,rank) VALUES($1,$2,$3,$4,$5,$6,$7,100,$8::integer,$8::integer)",[id(),f.s,f.r,f.g,f.t,f.m,id(),rank]);
 const results=await Promise.allSettled([insert(1),insert(2)]);
 expect(results.filter(x=>x.status==='fulfilled')).toHaveLength(1);
 await db.pool.query("INSERT INTO round_results(round_id,session_id,correct_count) VALUES($1,$2,0)",[f.r,f.s]);
 await expect(db.pool.query("INSERT INTO round_results(round_id,session_id,correct_count) VALUES($1,$2,0)",[f.r,f.s])).rejects.toMatchObject({code:'23505'});
});
it('題組可重複顯示標號且只允許一個進行中回合',async()=>{
 const f=await fixture(), g2=id(), q2=id();
 await db.pool.query("INSERT INTO question_groups VALUES($1,$2,$3,2,'2')",[g2,f.s,f.d]);
 await db.pool.query("INSERT INTO questions VALUES($1,$2,$3,1,'1','',$4)",[q2,f.s,g2,{start:4,end:7}]);
 expect((await db.pool.query("SELECT id FROM questions WHERE label='1'")).rows).toHaveLength(2);
 await expect(db.pool.query("INSERT INTO rounds(id,session_id,group_id,status) VALUES($1,$2,$3,'OPEN')",[id(),f.s,g2])).rejects.toMatchObject({code:'23505'});
});

