import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { localDatabaseUrl } from '../../apps/server/src/db.js';
import { migrate } from '../../apps/server/src/migrate.js';
export async function testDatabase() {
  const url = process.env.TEST_DATABASE_URL ?? localDatabaseUrl;
  const admin = new pg.Pool({ connectionString: url });
  const schema = 'test_' + randomUUID().replaceAll('-', '');
  await admin.query(`CREATE SCHEMA "${schema}"`);
  const pool = new pg.Pool({ connectionString: url, options: `-c search_path=${schema}`, max: 12 });
  try { await migrate(pool); }
  catch (e) { await pool.end(); await admin.query(`DROP SCHEMA "${schema}" CASCADE`); await admin.end(); throw e; }
  return { pool, schema, async close() { await pool.end(); await admin.query(`DROP SCHEMA "${schema}" CASCADE`); await admin.end(); } };
}
