import { spawn } from "node:child_process"
import { resolve } from "node:path"
import { cleanupGeneratedNextFiles } from "./cleanup-next-generated-files.mjs"

const playwrightArgs = process.argv.slice(2)
const playwrightCliPath = resolve(process.cwd(), "node_modules", "playwright", "cli.js")

const playwrightProcess = spawn(process.execPath, [playwrightCliPath, "test", ...playwrightArgs], {
  cwd: process.cwd(),
  env: process.env,
  stdio: "inherit",
})

playwrightProcess.on("exit", (code) => {
  cleanupGeneratedNextFiles()
  process.exit(code ?? 1)
})

playwrightProcess.on("error", (error) => {
  cleanupGeneratedNextFiles()
  throw error
})
