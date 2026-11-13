import { existsSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
const projectRoot = path.resolve('.local');
const root = process.env.PG_DATA_ROOT ?? (/[^\x00-\x7F]/.test(projectRoot) ? path.join(os.tmpdir(), 'guided-notes-pg-' + createHash('sha256').update(process.cwd()).digest('hex').slice(0, 12)) : projectRoot);
const data = path.join(root, 'postgres');
const bin = process.env.PG_BIN ?? (process.platform === 'win32' ? 'C:/Program Files/PostgreSQL/17/bin' : '');
const exe = name => path.join(bin, name + (process.platform === 'win32' ? '.exe' : ''));
function run(name, args, allowFailure = false) {
  const result = spawnSync(exe(name), args, { encoding: 'utf8', windowsHide: true, stdio: args.includes('start') ? 'ignore' : 'pipe' });
  if (result.status !== 0 && !allowFailure) throw new Error(`${name}: ${result.stderr || result.error || result.stdout}`);
  return result;
}
mkdirSync(root, { recursive: true });
if (process.argv[2] === 'stop') {
  if (existsSync(path.join(data, 'PG_VERSION'))) run('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop']);
} else {
  if (!existsSync(path.join(data, 'PG_VERSION'))) {
    const password = path.join(root, 'pg-password');
    writeFileSync(password, 'quiz_local_only\n', { mode: 0o600 });
    run('initdb', ['-D', data, '-U', 'quiz', '--pwfile', password, '--auth=scram-sha-256', '--encoding=UTF8', '--locale=C']);
  }
  const running = run('pg_ctl', ['-D', data, 'status'], true);
  if (running.status !== 0) run('pg_ctl', ['-D', data, '-l', path.join(root, 'postgres.log'), '-o', '-p 55432 -h 127.0.0.1', '-w', 'start']);
  process.env.PGPASSWORD = 'quiz_local_only';
  const found = run('psql', ['-h','127.0.0.1','-p','55432','-U','quiz','-d','postgres','-tAc',"SELECT 1 FROM pg_database WHERE datname='quiz'"]);
  if (!found.stdout.trim()) run('createdb', ['-h','127.0.0.1','-p','55432','-U','quiz','quiz']);
  console.log('專案 PostgreSQL 已啟動於 127.0.0.1:55432；此預設密碼僅供本機開發。');
}



