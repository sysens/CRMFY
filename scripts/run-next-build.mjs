import { spawn } from "node:child_process"
import { pathToFileURL } from "node:url"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"

const nextCliPath = resolve(process.cwd(), "node_modules", "next", "dist", "bin", "next")
const forwardedArgs = process.argv.slice(2)
const hasExplicitBundlerFlag = forwardedArgs.some(
  (arg) => arg === "--webpack" || arg === "--turbo" || arg === "--turbopack"
)
const shouldUseWebpack =
  process.env.NEXT_FORCE_WEBPACK === "1" ||
  process.env.NEXT_BUILD_ENGINE === "webpack" ||
  process.env.NEXT_DISABLE_TURBOPACK === "1"
const bundlerArgs = hasExplicitBundlerFlag ? [] : shouldUseWebpack ? ["--webpack"] : ["--turbopack"]
const nextArgs = ["build", ...bundlerArgs, ...forwardedArgs]
const buildHeapMb = process.env.NEXT_BUILD_HEAP_MB ?? "6144"

if (process.env.CRMFY_NEXT_BUILD_REEXEC !== "1") {
  const currentScriptPath = fileURLToPath(import.meta.url)
  const child = spawn(
    process.execPath,
    [`--max-old-space-size=${buildHeapMb}`, currentScriptPath, ...process.argv.slice(2)],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        CRMFY_NEXT_BUILD_REEXEC: "1",
        ...(shouldUseWebpack ? {} : { NEXT_DISABLE_TURBOPACK: "0" }),
      },
      stdio: "inherit",
    }
  )

  child.on("exit", (code) => {
    process.exit(code ?? 1)
  })

  child.on("error", (error) => {
    throw error
  })
} else {
  const nextCliUrl = pathToFileURL(nextCliPath).href
  process.argv = [process.execPath, nextCliPath, ...nextArgs]
  await import(nextCliUrl)
}
