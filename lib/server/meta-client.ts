export * from "./services/meta/meta.types"
export * from "./services/meta/meta-auth.service"
export * from "./services/meta/meta-messaging.service"
export * from "./services/meta/meta-webhook.service"
// Alias for backward compatibility if needed, or ensure route.ts imports match
export { processInstagramMessage as processInstagramWebhook, processFacebookMessage as processFacebookWebhook } from "./services/meta/meta-webhook.service"
