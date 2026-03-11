import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"

const cacheLifeStubPath = resolve(process.cwd(), ".next/types/cache-life.d.ts")

mkdirSync(dirname(cacheLifeStubPath), { recursive: true })

if (!existsSync(cacheLifeStubPath)) {
  writeFileSync(cacheLifeStubPath, "export {}\n")
}
