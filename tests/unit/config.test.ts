import { describe, it, expect } from 'vitest';
import { createPool } from '../../apps/server/src/db.js';
describe('正式環境設定', () => {
  it('未設定資料庫時拒絕使用開發密碼', () => {
    const mode = process.env.NODE_ENV; const url = process.env.DATABASE_URL;
    try { process.env.NODE_ENV='production'; delete process.env.DATABASE_URL; expect(() => createPool()).toThrow('DATABASE_URL'); }
    finally { process.env.NODE_ENV=mode; if (url === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL=url; }
  });
});
