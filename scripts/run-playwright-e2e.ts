import { cleanupGeneratedNextFiles } from "./cleanup-next-generated-files"

async function runCommand(command: string[]): Promise<number> {
  const child = Bun.spawn(command, {
    cwd: process.cwd(),
    env: process.env,
    stdout: "inherit",
    stderr: "inherit",
  })

  return await child.exited
}

const playwrightArgs = process.argv.slice(2)

try {
  const exitCode = await runCommand(["bunx", "playwright", "test", ...playwrightArgs])
  cleanupGeneratedNextFiles()
  process.exit(exitCode)
} catch (error) {
  cleanupGeneratedNextFiles()
  throw error
}
