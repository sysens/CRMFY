import { spawn } from "node:child_process"

const scriptName = process.argv[2]
const scriptArgs = process.argv.slice(3)
const heapMb = process.env.TYPE_CHECK_NODE_HEAP_MB?.trim() || "4096"
const heapFlagPattern = /--max-old-space-size=\d+/

function buildNodeOptions(existingOptions) {
  const existing = existingOptions?.trim()
  if (existing && heapFlagPattern.test(existing)) {
    return existing
  }

  return [existing, `--max-old-space-size=${heapMb}`].filter(Boolean).join(" ")
}

if (!scriptName) {
  console.error("Usage: node scripts/run-with-node-heap.mjs <package-script> [...args]")
  process.exit(1)
}

const child = spawn("bun", ["run", scriptName, ...scriptArgs], {
  env: {
    ...process.env,
    NODE_OPTIONS: buildNodeOptions(process.env.NODE_OPTIONS),
  },
  shell: process.platform === "win32",
  stdio: "inherit",
})

child.on("error", (error) => {
  console.error(`Failed to start package script "${scriptName}": ${error.message}`)
  process.exit(1)
})

child.on("exit", (code, signal) => {
  if (signal) {
    console.error(`Package script "${scriptName}" stopped with signal ${signal}`)
    process.exit(1)
  }

  process.exit(code ?? 1)
})
