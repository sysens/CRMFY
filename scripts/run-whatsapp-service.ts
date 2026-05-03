/**
 * WhatsApp service entry: CRMFY_WORKER=1 ni DB client yuklanishidan oldin o‘rnatadi.
 */
import "dotenv/config"
process.env.CRMFY_WORKER = "1"
process.env.CRMFY_SERVICE_NAME = process.env.CRMFY_SERVICE_NAME || "whatsapp"
await import("../workers/whatsapp-service")
