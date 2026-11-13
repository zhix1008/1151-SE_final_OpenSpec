import { spawn, spawnSync } from 'node:child_process';

const actions = {
  start: ['up', '-d', '--wait'],
  stop: ['down'],
  status: ['ps'],
};
const action = process.argv[2];
const args = actions[action];
if (!Array.isArray(args)) throw new Error('請指定 start、stop 或 status');

// Windows may have Docker Desktop, or the engine may live inside Ubuntu WSL.
const options = { stdio: 'inherit', windowsHide: true };
let result = spawnSync('docker', ['compose', ...args], options);
if (process.platform === 'win32' && result.error?.code === 'ENOENT') {
  const distroArgs = ['-d', process.env.QUIZ_WSL_DISTRO || 'Ubuntu', '--'];
  result = spawnSync('wsl.exe', [...distroArgs, 'docker', 'compose', ...args], options);
  if (action === 'start' && result.status === 0) {
    // WSL can shut down when its last foreground command exits, even with Docker running.
    // Keep one waiter per distro until the project's database stops.
    const waiter = spawn('wsl.exe', [...distroArgs, 'flock', '-n', '/tmp/guided-notes-dev-wsl.lock',
      'docker', 'compose', 'wait', 'postgres'], { detached: true, stdio: 'ignore', windowsHide: true });
    waiter.unref();
  }
}
if (result.error) console.error(result.error.message);
process.exitCode = result.status ?? 1;
