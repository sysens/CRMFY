export {}

const bunExecutable = process.execPath

const lintProcess = Bun.spawn({
  cmd: [bunExecutable, "x", "eslint", ".", "--ext", ".js,.jsx,.ts,.tsx"],
  cwd: process.cwd(),
  env: {
    ...process.env,
    ESLINT_USE_FLAT_CONFIG: "false",
  },
  stdin: "inherit",
  stdout: "inherit",
  stderr: "inherit",
})

const exitCode = await lintProcess.exited

if (exitCode !== 0) {
  process.exit(exitCode)
}

process.stdout.write("Linting completed\n")
