import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath,pathToFileURL } from 'node:url';
import path from 'node:path';
import type pg from 'pg';
import { createPool } from './db.js';
import { syncTeacherPassword } from './teacher-accounts.js';
export async function migrate(pool: pg.Pool, resetTeacherPassword=false) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(17420301)');
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    const dir = fileURLToPath(new URL('../../../db/migrations/', import.meta.url));
    for (const name of (await readdir(dir)).filter(n => /^\d+_.*\.(sql|ts)$/.test(n)).sort()) {
      if ((await client.query('SELECT 1 FROM schema_migrations WHERE name=$1', [name])).rowCount) continue;
      const file=path.join(dir,name);
      if(name.endsWith('.sql'))await client.query(await readFile(file,'utf8'));
      else await (await import(pathToFileURL(file).href)).up(client);
      await client.query('INSERT INTO schema_migrations(name) VALUES($1)', [name]);
    }
    await syncTeacherPassword(client,resetTeacherPassword);
    await client.query('COMMIT');
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const pool = createPool();
  try { await migrate(pool,process.argv.includes('--reset-teacher-password')); console.log('資料庫 migration 完成'); }
  finally { await pool.end(); }
}
