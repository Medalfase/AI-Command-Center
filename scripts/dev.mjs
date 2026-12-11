// Starts the API server and the Vite client together; Ctrl+C stops both.
import { spawn } from 'node:child_process';
const procs = [
  spawn('npm', ['run', 'start', '-w', '@acc/server'], { stdio: 'inherit' }),
  spawn('npm', ['run', 'dev', '-w', '@acc/client'], { stdio: 'inherit' }),
];
const stop = () => { for (const p of procs) p.kill('SIGTERM'); process.exit(0); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);
for (const p of procs) p.on('exit', (code) => { if (code) { console.error('a process exited with', code); stop(); } });
