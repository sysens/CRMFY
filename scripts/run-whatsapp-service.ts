/**
 * WhatsApp service entry: CRMFY_WORKER=1 ni DB client yuklanishidan oldin o‘rnatadi.
 */
import "dotenv/config"
process.env.CRMFY_WORKER = "1"
await import("../workers/whatsapp-service")
