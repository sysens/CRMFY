import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

const ROOT = path.resolve(__dirname, '../..')
const read = (file: string) => readFileSync(path.join(ROOT, file), 'utf8').replace(/\r\n/g, '\n')

function resolveImport(fromFile: string, specifier: string): string | null {
  const base = path.join(path.dirname(fromFile), specifier)
  const match = [base, `${base}.ts`, `${base}.mjs`].find((file) => path.extname(file) && existsSync(path.join(ROOT, file)))
  return match ? match.replaceAll('\\', '/') : null
}

/** scripts/ ichidagi faylga nisbiy importlar orqali kerak bo'ladigan barcha scripts/ fayllari. */
function collectScriptFiles(entry: string, seen = new Set<string>()): Set<string> {
  if (seen.has(entry)) return seen
  seen.add(entry)
  for (const [, specifier] of read(entry).matchAll(/from ["'](\.{1,2}\/[^"']+)["']/g)) {
    const file = resolveImport(entry, specifier!)
    expect(file, `${entry} -> ${specifier}`).not.toBeNull()
    if (file!.startsWith('scripts/')) collectScriptFiles(file!, seen)
  }
  return seen
}

describe('production image', () => {
  const runtimeStage = read('Dockerfile.runtime').split(' AS runtime\n')[1] ?? ''

  it.each(['scripts/create-admin.ts', 'scripts/run-worker.ts', 'scripts/run-whatsapp-service.ts', 'scripts/cron-runner.mjs'])(
    '%s uchun kerakli barcha skriptlarni o\'z ichiga oladi',
    (entry) => {
      for (const file of collectScriptFiles(entry)) {
        expect(runtimeStage).toContain(` /app/${file} ./${file}\n`)
      }
    }
  )
})

describe('docker-compose.yml', () => {
  const services = new Map(
    (read('docker-compose.yml').split('\nservices:\n')[1] ?? '')
      .split('\nvolumes:\n')[0]!
      .split(/^ {2}(?=crmfy-[a-z-]+:\n)/m)
      .slice(1)
      .map((block) => [block.slice(0, block.indexOf(':')), block] as const)
  )

  it('baza ishlatadigan barcha servislar umumiy ulanish manzilini oladi', () => {
    for (const name of ['crmfy-migrate', 'crmfy-web', 'crmfy-worker', 'crmfy-whatsapp', 'crmfy-telegram']) {
      expect(services.get(name), name).toContain('<<: *database-env')
    }
  })

  it('Redis talab qiladigan servislar REDIS_URL oladi va Redis\'ni kutadi', () => {
    for (const name of ['crmfy-web', 'crmfy-worker', 'crmfy-whatsapp', 'crmfy-telegram']) {
      expect(services.get(name), name).toContain('REDIS_URL: redis://')
      expect(services.get(name), name).toMatch(/crmfy-redis:\n\s+condition: service_healthy/)
    }
  })

  it('migratsiya bazani kutadi va baza tashqariga ochilmaydi', () => {
    expect(services.get('crmfy-migrate')).toMatch(/crmfy-postgres:\n\s+condition: service_healthy/)
    expect(services.get('crmfy-postgres')).not.toMatch(/^ {4}ports:/m)
    expect(services.get('crmfy-postgres')).not.toContain('dokploy-network')
  })
})
