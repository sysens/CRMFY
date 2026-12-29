#!/usr/bin/env node
/**
 * Runtime image build paytida ishlaydi (Dockerfile.runtime).
 *
 * Turbopack server output `.next/node_modules/<pkg>-<hash>` symlinklarini
 * `../../node_modules/<pkg>` ga yaratadi. Runtime image production-only
 * node_modules ishlatgani uchun har bir symlink target'i mavjudligini tekshiramiz —
 * buzilgan external runtime'da emas, build'da aniqlansin.
 *
 * Exit code: 0 = hammasi joyida (yoki .next/node_modules yo'q), 1 = buzilgan symlink bor.
 */
import { existsSync, lstatSync, readdirSync, readlinkSync } from "node:fs"
import { join, resolve } from "node:path"

const root = resolve(process.argv[2] ?? process.cwd())
const externalsDir = join(root, ".next", "node_modules")

if (!existsSync(externalsDir)) {
  console.log("[verify-next-externals] .next/node_modules yo'q — tekshiriladigan external yo'q")
  process.exit(0)
}

function collectEntries(directory) {
  const entries = []
  for (const name of readdirSync(directory)) {
    const fullPath = join(directory, name)
    const stats = lstatSync(fullPath)
    if (name.startsWith("@") && stats.isDirectory() && !stats.isSymbolicLink()) {
      entries.push(...collectEntries(fullPath))
      continue
    }
    entries.push({ name: fullPath.slice(externalsDir.length + 1), fullPath, isSymlink: stats.isSymbolicLink() })
  }
  return entries
}

const entries = collectEntries(externalsDir)
const broken = entries.filter((entry) => entry.isSymlink && !existsSync(entry.fullPath))

if (broken.length > 0) {
  console.error("[verify-next-externals] Buzilgan Turbopack external symlinklar (runtime node_modules'da paket yo'q):")
  for (const entry of broken) {
    console.error(`  - ${entry.name} -> ${readlinkSync(entry.fullPath)}`)
  }
  console.error(
    "[verify-next-externals] Paketni package.json `dependencies` ga o'tkazing yoki RUNTIME_NODE_MODULES_STAGE=builder bilan build qiling."
  )
  process.exit(1)
}

console.log(`[verify-next-externals] OK: ${entries.length} external tekshirildi`)
