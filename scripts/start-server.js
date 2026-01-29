/**
 * Production server start – PORT ni env dan o'qiydi (Railway, Render va boshqalar).
 * next ni node_modules orqali ishga tushiramiz (npx/bunx ga bog'liq emas).
 */
const { spawn } = require('child_process');
const path = require('path');

const port = process.env.PORT || '3000';
const host = '0.0.0.0';
const cwd = path.join(__dirname, '..');
const nextBin = path.join(cwd, 'node_modules', 'next', 'dist', 'bin', 'next');

const proc = spawn(
  process.execPath,
  [nextBin, 'start', '-p', port, '-H', host],
  { stdio: 'inherit', env: process.env, cwd }
);

proc.on('error', (err) => {
  console.error('Start error:', err);
  process.exit(1);
});

proc.on('exit', (code, signal) => {
  if (signal) process.exit(1);
  process.exit(code ?? 0);
});
