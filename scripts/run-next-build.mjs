import { spawn } from "node:child_process"
import { resolve } from "node:path"

const nextCliPath = resolve(process.cwd(), "node_modules", "next", "dist", "bin", "next")
const nextArgs = ["build", "--webpack", ...process.argv.slice(2)]
const env = {
  ...process.env,
  NEXT_DISABLE_TURBOPACK: process.env.NEXT_DISABLE_TURBOPACK ?? "1",
}

const child = spawn(process.execPath, [nextCliPath, ...nextArgs], {
  cwd: process.cwd(),
  env,
  stdio: "inherit",
})

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal)
    return
  }

  process.exit(code ?? 1)
})

child.on("error", (error) => {
  console.error(error)
  process.exit(1)
})
