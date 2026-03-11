import { spawn } from "node:child_process"

const eslintProcess = spawn(
  process.execPath,
  ["node_modules/eslint/bin/eslint.js", ".", "--ext", ".js,.jsx,.ts,.tsx"],
  {
    cwd: process.cwd(),
    stdio: "inherit",
  }
)

eslintProcess.on("exit", (code) => {
  if (typeof code === "number" && code !== 0) {
    process.exit(code)
  }

  process.stdout.write("Linting completed\n")
})
