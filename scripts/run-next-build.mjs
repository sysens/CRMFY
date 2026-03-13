import { pathToFileURL } from "node:url"
import { resolve } from "node:path"

process.env.NEXT_DISABLE_TURBOPACK = process.env.NEXT_DISABLE_TURBOPACK ?? "1"

const nextCliPath = resolve(process.cwd(), "node_modules", "next", "dist", "bin", "next")
const nextCliUrl = pathToFileURL(nextCliPath).href
const nextArgs = ["build", "--webpack", ...process.argv.slice(2)]

process.argv = [process.execPath, nextCliPath, ...nextArgs]

await import(nextCliUrl)
