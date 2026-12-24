// `npm run dev`: builds and runs the API, again on every change (node --watch-path restarts this script).
import { spawn } from 'node:child_process';

// The files go to the RustFS container of `npm run db:up`, unless the shell names another S3 service.
const files = {
  S3_ENDPOINT: 'http://127.0.0.1:7889',
  S3_BUCKET: 'magnetary',
  S3_ACCESS_KEY_ID: 'magnetary',
  S3_SECRET_ACCESS_KEY: 'magnetary-files',
};
const env = process.env.S3_ENDPOINT ? process.env : { ...process.env, ...files };
const server = spawn('cargo', ['run', '--quiet'], { stdio: 'inherit', env });
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.kill('SIGTERM');
    server.once('exit', () => process.exit());
  });
}
