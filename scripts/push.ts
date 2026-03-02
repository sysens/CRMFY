/**
 * 1) bun run build
 * 2) git add .
 * 3) commit xabarini so'raydi → git commit -m "<xabar>"
 * 4) git push origin main
 *
 * Ishga tushirish: bun run push
 */

import { execSync, spawnSync, type ExecSyncOptions } from 'child_process'

const shellPath = process.platform === 'win32' ? (process.env.COMSPEC ?? 'cmd.exe') : '/bin/sh'
const execOpts: ExecSyncOptions = { stdio: 'inherit', shell: shellPath }

function run(cmd: string): void {
  execSync(cmd, execOpts)
}

function runGit(args: string[]): void {
  const r = spawnSync('git', args, { stdio: 'inherit', shell: false })
  if (r.status !== 0) process.exit(r.status ?? 1)
}

function main() {
  console.log('1/4 Build ishlanmoqda...')
  try {
    run('bun run build')
  } catch {
    console.error('Build xato bilan tugadi. Push bekor qilindi.')
    process.exit(1)
  }
  console.log('   OK.\n')

  console.log('2/4 git add .')
  runGit(['add', '.'])
  console.log('   OK.\n')

  const msg = prompt("3/4 Commit xabari (message): ")
  const commitMsg = (msg ?? '').trim() || 'Update'
  const commitResult = spawnSync('git', ['commit', '-m', commitMsg], { stdio: 'inherit', shell: false })
  if (commitResult.status !== 0) {
    console.error('Commit xato (bo\'sh o\'zgarish yoki boshqa sabab). Davom etilmoqda...')
  }
  console.log('   OK.\n')

  console.log('4/4 git push origin main')
  runGit(['push', 'origin', 'main'])
  console.log('   OK.\nTugadi.')
}

main()
