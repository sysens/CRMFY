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
  {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: process.env,
    cwd
  }
);
proc.stdout.on('data', d => console.log(d.toString()));
proc.stderr.on('data', d => console.warn(d.toString()));
