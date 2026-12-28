/**
 * WhatsApp service entry: CRMFY_WORKER=1 ni DB client yuklanishidan oldin o‘rnatadi.
 *
 * CRMFY_PROCESS_ROLE=whatsapp — lib/server/logger.ts fatal process xatolarini
 * loglaydi va uncaughtException'da exit(1) qiladi (unhandledRejection uchun
 * CRMFY_EXIT_ON_UNHANDLED_REJECTION bilan boshqariladi).
 */
import "dotenv/config"
process.env.CRMFY_WORKER = "1"
process.env.CRMFY_SERVICE_NAME = process.env.CRMFY_SERVICE_NAME || "whatsapp"
process.env.CRMFY_PROCESS_ROLE = process.env.CRMFY_PROCESS_ROLE || "whatsapp"
await import("../workers/whatsapp-service")
