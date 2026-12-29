/**
 * Worker entry: CRMFY_WORKER=1 ni DB client yuklanishidan oldin o‘rnatadi,
 * shunda Prisma Optimize extension worker kontekstida ishlatilmaydi (tracing span xatosi oldini oladi).
 *
 * CRMFY_PROCESS_ROLE=worker — lib/server/logger.ts fatal process xatosida
 * (uncaughtException / unhandledRejection) loglab, process'ni exit(1) qiladi;
 * orkestrator (compose `restart: unless-stopped`) uni qayta ko'taradi.
 */
import "dotenv/config"
import { startHeartbeat } from "./lib/heartbeat.mjs"

process.env.CRMFY_WORKER = "1"
process.env.CRMFY_SERVICE_NAME = process.env.CRMFY_SERVICE_NAME || "worker"
process.env.CRMFY_PROCESS_ROLE = process.env.CRMFY_PROCESS_ROLE || "worker"

// Container healthcheck uchun event-loop heartbeat (scripts/container-healthcheck.mjs).
startHeartbeat(process.env.CRMFY_PROCESS_ROLE)

await import("../workers/worker")
