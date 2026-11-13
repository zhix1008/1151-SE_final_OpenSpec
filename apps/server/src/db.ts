import pg from 'pg';
export const localDatabaseUrl = 'postgresql://quiz:quiz_local_only@127.0.0.1:55432/quiz';
export function createPool(url = process.env.DATABASE_URL ?? localDatabaseUrl) {
  if (process.env.NODE_ENV === 'production' && !process.env.DATABASE_URL) throw new Error('正式環境必須設定 DATABASE_URL');
  return new pg.Pool({ connectionString: url, max: 12, connectionTimeoutMillis: 5000 });
}
export async function transaction<T>(pool:pg.Pool, work:(client:pg.PoolClient)=>Promise<T>):Promise<T> {
 const c=await pool.connect();
 try {await c.query('BEGIN');const value=await work(c);await c.query('COMMIT');return value;}
 catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
