import { it, expect } from 'vitest';
import request from 'supertest';
import { testDatabase } from '../helpers/database.js';
import { migrate } from '../../apps/server/src/migrate.js';
import { createApp } from '../../apps/server/src/app.js';
it('全新 schema migration 可重跑，健康檢查實際連接 PostgreSQL', async () => {
  const db=await testDatabase();
  try {
    const before=(await db.pool.query('SELECT name FROM schema_migrations ORDER BY name')).rows;
    await migrate(db.pool);
    expect((await db.pool.query('SELECT name FROM schema_migrations ORDER BY name')).rows).toEqual(before);
    const response=await request(createApp(db.pool)).get('/api/health');
    expect(response.status).toBe(200); expect(response.body.database).toBe('connected');
  } finally { await db.close(); }
});


