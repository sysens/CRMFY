import { existsSync } from "node:fs"

type ServiceConfig = {
  name: string
  script: string
  env: Record<string, string>
}

const bunExecutable = process.execPath

/**
 * `bun run local`: web `next dev` o'rniga oldindan yig'ilgan (`bun run build`) variantdan ishlaydi —
 * sahifalar darhol ochiladi va bir necha GB kam xotira oladi. Kod o'zgarishi qayta build talab qiladi.
 */
const useBuiltWeb = process.argv.includes("--built")

if (useBuiltWeb && !existsSync(".next/BUILD_ID")) {
  process.stderr.write("[local] Build topilmadi. Avval ishga tushiring: bun run build\n")
  process.exit(1)
}

const services: ServiceConfig[] = [
  {
    name: "web",
    script: useBuiltWeb ? "start" : "dev:web:raw",
    env: {
      PORT: "3000",
      ...(useBuiltWeb
        ? // http://localhost da HTTPS yo'q, shuning uchun Secure cookie o'chiriladi.
          { APP_URL: "http://localhost:3000", AUTH_COOKIE_SECURE: "false" }
        : { APP_URL: "http://127.0.0.1:3000", NEXT_PUBLIC_APP_URL: "http://127.0.0.1:3000" }),
      TELEGRAM_SERVICE_URL: "http://127.0.0.1:3002",
      WHATSAPP_SERVICE_URL: "http://127.0.0.1:3001",
    },
  },
  {
    name: "whatsapp",
    script: "dev:whatsapp:raw",
    env: {
      PORT: "3001",
    },
  },
  {
    name: "telegram",
    script: "dev:telegram:raw",
    env: {
      PORT: "3002",
    },
  },
  {
    // Navbatlar, avtomatlashtirish va eslatmalar shu processda ishlaydi.
    name: "worker",
    script: "worker",
    env: {
      TELEGRAM_SERVICE_URL: "http://127.0.0.1:3002",
      WHATSAPP_SERVICE_URL: "http://127.0.0.1:3001",
    },
  },
]

function writePrefixed(prefix: string, chunk: string) {
  for (const line of chunk.split(/\r?\n/)) {
    if (line.length === 0) continue
    process.stdout.write(`[${prefix}] ${line}\n`)
  }
}

async function pipeOutput(stream: ReadableStream<Uint8Array> | null, prefix: string) {
  if (!stream) return

  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let buffer = ""

  while (true) {
    const { value, done } = await reader.read()
    if (done) break

    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split(/\r?\n/)
    buffer = lines.pop() ?? ""
    for (const line of lines) {
      if (line.length === 0) continue
      process.stdout.write(`[${prefix}] ${line}\n`)
    }
  }

  buffer += decoder.decode()
  if (buffer.length > 0) {
    writePrefixed(prefix, buffer)
  }
}

function startService(config: ServiceConfig) {
  const proc = Bun.spawn({
    cmd: [bunExecutable, "run", config.script],
    cwd: process.cwd(),
    env: {
      ...process.env,
      ...config.env,
      FORCE_COLOR: process.env.FORCE_COLOR || "1",
    },
    stdin: "inherit",
    stdout: "pipe",
    stderr: "pipe",
  })

  void pipeOutput(proc.stdout, config.name)
  void pipeOutput(proc.stderr, config.name)

  return proc
}

const ensurePrisma = Bun.spawnSync({
  cmd: [bunExecutable, "run", "prisma:ensure"],
  cwd: process.cwd(),
  env: {
    ...process.env,
    FORCE_COLOR: process.env.FORCE_COLOR || "1",
  },
  stdout: "inherit",
  stderr: "inherit",
})

if (ensurePrisma.exitCode !== 0) {
  process.stderr.write(`[dev] Prisma client preparation failed with code ${ensurePrisma.exitCode}\n`)
  process.exit(ensurePrisma.exitCode)
}

const running = services.map((service) => ({
  service,
  process: startService(service),
}))

let shuttingDown = false

async function shutdown(reason: string, exitCode = 0) {
  if (shuttingDown) return
  shuttingDown = true

  process.stdout.write(`[dev] Stopping services (${reason})...\n`)

  for (const { process: child } of running) {
    child.kill()
  }

  await Promise.allSettled(running.map(({ process: child }) => child.exited))
  process.exit(exitCode)
}

process.stdout.write("[dev] Starting web on http://127.0.0.1:3000, whatsapp-service on http://127.0.0.1:3001, telegram-service on http://127.0.0.1:3002 and worker\n")
if (!useBuiltWeb) process.stdout.write("[dev] Web service runs with webpack in development because Next.js 16.1.6 Turbopack resolves /api/auth/* GET routes as 404 in this repo. Use `bun run dev:web:turbopack` only for isolated debugging.\n")

for (const { service, process: child } of running) {
  void child.exited.then((code) => {
    if (shuttingDown) return

    const normalizedCode = typeof code === "number" ? code : 1
    process.stdout.write(`[dev] ${service.name} exited with code ${normalizedCode}\n`)
    void shutdown(`${service.name} exited`, normalizedCode)
  })
}

process.on("SIGINT", () => {
  void shutdown("SIGINT")
})

process.on("SIGTERM", () => {
  void shutdown("SIGTERM")
})

await Promise.all(running.map(({ process: child }) => child.exited))
