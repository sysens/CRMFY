/**
 * Worker entry: CRMFY_WORKER=1 ni DB client yuklanishidan oldin o‘rnatadi,
 * shunda Prisma Optimize extension worker kontekstida ishlatilmaydi (tracing span xatosi oldini oladi).
 */
import "dotenv/config"
process.env.CRMFY_WORKER = "1"
process.env.CRMFY_SERVICE_NAME = process.env.CRMFY_SERVICE_NAME || "worker"
await import("../workers/worker")
