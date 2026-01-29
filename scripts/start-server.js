/**
 * Production server start – PORT ni env dan o'qiydi (Railway, Render va boshqalar).
 * Shell expansion (${PORT:-3000}) ba'zi muhitlarda xato beradi, shuning uchun Node orqali.
 * Ishga tushirish: node scripts/start-server.js yoki "start": "node scripts/start-server.js"
 */
const { spawn } = require('child_process');
const path = require('path');

const port = process.env.PORT || '3000';
const host = '0.0.0.0';
const cwd = path.join(__dirname, '..');

const proc = spawn(
  'bunx',
  ['next', 'start', '-p', port, '-H', host],
  { stdio: 'inherit', env: process.env, cwd, shell: true }
);

proc.on('exit', (code) => {
  process.exit(code ?? 0);
});
