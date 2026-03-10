import { rmSync } from "node:fs"

function getDefinedEnv(): Record<string, string> {
  return Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string"
    )
  )
}

const env = getDefinedEnv()
const distDir = env.NEXT_DIST_DIR || ".next-e2e"

rmSync(distDir, { recursive: true, force: true })

const buildProcess = Bun.spawn(["bun", "run", "build"], {
  env,
  stdout: "inherit",
  stderr: "inherit",
})

const buildExitCode = await buildProcess.exited
if (buildExitCode !== 0) {
  process.exit(buildExitCode)
}

const startProcess = Bun.spawn(["bun", "run", "start", "--", "--port", "3000"], {
  env,
  stdout: "inherit",
  stderr: "inherit",
})

function forwardSignal(signal: NodeJS.Signals): void {
  if (!startProcess.killed) {
    startProcess.kill(signal)
  }
}

process.on("SIGINT", () => forwardSignal("SIGINT"))
process.on("SIGTERM", () => forwardSignal("SIGTERM"))

const startExitCode = await startProcess.exited
process.exit(startExitCode)
