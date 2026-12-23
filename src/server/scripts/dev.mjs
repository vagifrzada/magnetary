// `npm run dev`: builds and runs the API, again on every change (node --watch-path restarts this script).
import { spawn } from 'node:child_process';

const server = spawn('cargo', ['run', '--quiet'], { stdio: 'inherit' });
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.kill('SIGTERM');
    server.once('exit', () => process.exit());
  });
}
