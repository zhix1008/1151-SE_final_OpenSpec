import pg from 'pg';
import { readFile,unlink } from 'node:fs/promises';
export default async function teardown(){
 let schema:string;try{schema=JSON.parse(await readFile('.local/e2e-database.json','utf8')).schema;}catch{return;}
 if(!/^test_e2e_[a-f0-9]{32}$/.test(schema))throw new Error('不合法測試 schema，拒絕清除');
 const pool=new pg.Pool({connectionString:process.env.TEST_DATABASE_URL??'postgresql://quiz:quiz_local_only@127.0.0.1:55432/quiz'});
 try{await pool.query(`DROP SCHEMA "${schema}" CASCADE`);await unlink('.local/e2e-database.json');}finally{await pool.end();}
}
