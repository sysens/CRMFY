#!/usr/bin/env node
/**
 * CRMFY cron runner — `crmfy-cron` compose servisi.
 *
 * `/api/cron/*` route'larini jadval bo'yicha `Authorization: Bearer $CRON_SECRET`
 * bilan chaqiradi. Tashqi dependency yo'q (faqat Node built-in), app image'idan
 * `node scripts/cron-runner.mjs` sifatida ishlaydi.
 *
 * Env:
 *   CRON_SECRET              (majburiy) web bilan bir xil secret
 *   CRON_TARGET_URL          default: http://crmfy-web:3000
 *   CRON_TIMEZONE            jadval timezone'i (IANA), default: UTC
 *   CRON_DISABLED_JOBS       vergul bilan: o'chiriladigan job nomlari
 *   CRON_ENABLE_CLEANUP      "true" bo'lsa retention `cleanup` job yoqiladi (default: o'chiq)
 *   CRON_SCHEDULE_<JOB>      jadvalni almashtirish, masalan CRON_SCHEDULE_WEEKLY_REPORTS="0 9 * * 1"
 *   CRMFY_HEARTBEAT_FILE     healthcheck heartbeat fayli (default: <tmpdir>/crmfy-cron.heartbeat)
 *
 * Bir job oldingi ishga tushirish tugamaguncha qayta boshlanmaydi (overlap guard).
 * Cron endpointlar idempotent bo'lmasligi mumkin, shuning uchun xato bo'lsa retry qilinmaydi —
 * keyingi jadval vaqtida qayta urinadi.
 */
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { resolveHeartbeatPath, writeHeartbeat } from "./lib/heartbeat.mjs"

export const CRON_JOBS = Object.freeze([
  { name: "sla-check", path: "/api/cron/sla-check", schedule: "* * * * *", timeoutMs: 55_000 },
  { name: "task-reminders", path: "/api/cron/task-reminders", schedule: "* * * * *", timeoutMs: 55_000 },
  // route maxDuration = 240s
  { name: "process-queues", path: "/api/cron/process-queues", schedule: "* * * * *", timeoutMs: 250_000 },
  { name: "check-stale-leads", path: "/api/cron/check-stale-leads", schedule: "0 * * * *", timeoutMs: 300_000 },
  // Retention: eski sessiya/token, outbox, o'qilgan bildirishnoma va webhook loglarini o'chiradi
  // (timeline va trash'ga tegmaydi). Retention siyosati tasdiqlanguncha opt-in (CRON_ENABLE_CLEANUP=true).
  { name: "cleanup", path: "/api/cron/cleanup", schedule: "0 3 * * *", timeoutMs: 600_000, optInEnv: "CRON_ENABLE_CLEANUP" },
  // Hisobot har bir administratorga haftada bir marta boradi; keyingi soatlar faqat xat yetib bormaganlar uchun
  { name: "weekly-reports", path: "/api/cron/weekly-reports", schedule: "0 8-12 * * 1", timeoutMs: 600_000 },
])

const FIELD_RANGES = [
  { min: 0, max: 59 }, // minute
  { min: 0, max: 23 }, // hour
  { min: 1, max: 31 }, // day of month
  { min: 1, max: 12 }, // month
  { min: 0, max: 7 }, // day of week (0 va 7 = yakshanba)
]

function parseCronField(field, { min, max }) {
  const values = new Set()
  for (const part of field.split(",")) {
    const [rangePart, stepPart] = part.split("/")
    const step = stepPart === undefined ? 1 : Number.parseInt(stepPart, 10)
    if (!Number.isInteger(step) || step <= 0) throw new Error(`Invalid cron step: ${part}`)

    let start
    let end
    if (rangePart === "*") {
      start = min
      end = max
    } else if (rangePart.includes("-")) {
      const [from, to] = rangePart.split("-").map((value) => Number.parseInt(value, 10))
      start = from
      end = to
    } else {
      start = Number.parseInt(rangePart, 10)
      end = stepPart === undefined ? start : max
    }

    if (!Number.isInteger(start) || !Number.isInteger(end) || start < min || end > max || start > end) {
      throw new Error(`Invalid cron field "${field}" (allowed ${min}-${max})`)
    }
    for (let value = start; value <= end; value += step) values.add(value)
  }
  return values
}

/** 5 maydonli cron ifodasi: "minute hour day-of-month month day-of-week". */
export function parseCronExpression(expression) {
  const fields = expression.trim().split(/\s+/)
  if (fields.length !== 5) throw new Error(`Cron expression must have 5 fields: "${expression}"`)
  const [minute, hour, dayOfMonth, month, dayOfWeek] = fields.map((field, index) =>
    parseCronField(field, FIELD_RANGES[index])
  )
  if (dayOfWeek.has(7)) dayOfWeek.add(0)
  return {
    minute,
    hour,
    dayOfMonth,
    month,
    dayOfWeek,
    dayOfMonthRestricted: fields[2] !== "*",
    dayOfWeekRestricted: fields[4] !== "*",
  }
}

const WEEKDAY_INDEX = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }

export function getZonedParts(date, timeZone) {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    minute: "numeric",
    hour: "numeric",
    day: "numeric",
    month: "numeric",
    weekday: "short",
  })
  const parts = Object.fromEntries(formatter.formatToParts(date).map((part) => [part.type, part.value]))
  return {
    minute: Number.parseInt(parts.minute, 10),
    hour: Number.parseInt(parts.hour, 10) % 24,
    dayOfMonth: Number.parseInt(parts.day, 10),
    month: Number.parseInt(parts.month, 10),
    dayOfWeek: WEEKDAY_INDEX[parts.weekday],
  }
}

export function cronMatches(parsed, date, timeZone = "UTC") {
  const parts = getZonedParts(date, timeZone)
  if (!parsed.minute.has(parts.minute) || !parsed.hour.has(parts.hour) || !parsed.month.has(parts.month)) {
    return false
  }
  const dayOfMonthMatch = parsed.dayOfMonth.has(parts.dayOfMonth)
  const dayOfWeekMatch = parsed.dayOfWeek.has(parts.dayOfWeek)
  // Standart cron semantikasi: ikkalasi ham cheklangan bo'lsa — OR.
  if (parsed.dayOfMonthRestricted && parsed.dayOfWeekRestricted) return dayOfMonthMatch || dayOfWeekMatch
  return dayOfMonthMatch && dayOfWeekMatch
}

function envFlag(value) {
  const normalized = value?.trim().toLowerCase()
  return normalized === "true" || normalized === "1" || normalized === "on"
}

function scheduleEnvKey(jobName) {
  return `CRON_SCHEDULE_${jobName.toUpperCase().replace(/[^A-Z0-9]+/g, "_")}`
}

/** Env asosida yoqilgan joblar ro'yxatini (parsed schedule bilan) qaytaradi. */
export function resolveJobs(env = process.env, jobs = CRON_JOBS) {
  const disabled = new Set(
    (env.CRON_DISABLED_JOBS ?? "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean)
  )

  return jobs
    .filter((job) => !disabled.has(job.name))
    .filter((job) => !job.optInEnv || envFlag(env[job.optInEnv]))
    .map((job) => {
      const schedule = env[scheduleEnvKey(job.name)]?.trim() || job.schedule
      return { ...job, schedule, parsedSchedule: parseCronExpression(schedule) }
    })
}

function log(level, message, fields = {}) {
  const line = JSON.stringify({ level, time: new Date().toISOString(), service: "crmfy-cron", msg: message, ...fields })
  if (level === "error" || level === "warn") console.error(line)
  else console.log(line)
}

async function runJob(job, { baseUrl, cronSecret }) {
  const startedAt = Date.now()
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), job.timeoutMs)

  try {
    const response = await fetch(new URL(job.path, baseUrl), {
      method: "GET",
      headers: {
        authorization: `Bearer ${cronSecret}`,
        accept: "application/json",
        "user-agent": "crmfy-cron/1.0",
      },
      signal: controller.signal,
    })
    const body = (await response.text()).slice(0, 500)
    const durationMs = Date.now() - startedAt

    if (!response.ok) {
      log("error", "cron job failed", {
        job: job.name,
        status: response.status,
        durationMs,
        body,
        hint:
          response.status === 401
            ? "CRON_SECRET mos emasligini yoki proxy /api/cron/* ni session talab qilib bloklayotganini tekshiring"
            : undefined,
      })
      return false
    }

    log("info", "cron job completed", { job: job.name, status: response.status, durationMs, body })
    return true
  } catch (error) {
    log("error", "cron job request error", {
      job: job.name,
      durationMs: Date.now() - startedAt,
      error: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
    })
    return false
  } finally {
    clearTimeout(timeout)
  }
}

function startScheduler() {
  const cronSecret = process.env.CRON_SECRET?.trim()
  if (!cronSecret) {
    log("error", "CRON_SECRET is required")
    process.exit(1)
  }

  const baseUrl = process.env.CRON_TARGET_URL?.trim() || "http://crmfy-web:3000"
  const timeZone = process.env.CRON_TIMEZONE?.trim() || "UTC"
  // Noto'g'ri timezone bo'lsa darhol xato bersin.
  getZonedParts(new Date(), timeZone)

  const jobs = resolveJobs(process.env)
  const heartbeatPath = resolveHeartbeatPath("cron")
  const running = new Map()
  let stopping = false
  let lastTickKey = ""
  let tickTimer = null

  log("info", "cron runner started", {
    baseUrl,
    timeZone,
    jobs: jobs.map((job) => `${job.name} [${job.schedule}]`),
  })

  const tick = () => {
    writeHeartbeat(heartbeatPath)
    if (stopping) return

    const now = new Date()
    const tickKey = `${now.getUTCFullYear()}-${now.getUTCMonth()}-${now.getUTCDate()}T${now.getUTCHours()}:${now.getUTCMinutes()}`
    if (tickKey !== lastTickKey) {
      lastTickKey = tickKey
      for (const job of jobs) {
        if (!cronMatches(job.parsedSchedule, now, timeZone)) continue
        if (running.has(job.name)) {
          log("warn", "cron job skipped: previous run still in progress", { job: job.name })
          continue
        }
        const run = runJob(job, { baseUrl, cronSecret }).finally(() => running.delete(job.name))
        running.set(job.name, run)
      }
    }

    // Keyingi minut boshidan ~1s keyin (soat siljishi/drift'ga chidamli).
    const delayMs = 60_000 - (Date.now() % 60_000) + 1_000
    tickTimer = setTimeout(tick, Math.min(delayMs, 30_000))
  }

  const shutdown = async (signal) => {
    if (stopping) return
    stopping = true
    if (tickTimer) clearTimeout(tickTimer)
    log("info", "cron runner stopping", { signal, inFlight: [...running.keys()] })
    const grace = new Promise((resolveGrace) => setTimeout(resolveGrace, 30_000).unref())
    await Promise.race([Promise.allSettled([...running.values()]), grace])
    process.exit(0)
  }

  process.on("SIGTERM", () => void shutdown("SIGTERM"))
  process.on("SIGINT", () => void shutdown("SIGINT"))

  tick()
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  startScheduler()
}
