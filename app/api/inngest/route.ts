import { serve } from "inngest/next"
import { inngest, allFunctions } from "@/lib/server/inngest"

const isDev = process.env.NODE_ENV !== "production"

console.log("[Inngest Route] Environment:", {
  isDev,
  nodeEnv: process.env.NODE_ENV,
  hasSigningKey: !!process.env.INNGEST_SIGNING_KEY,
  hasEventKey: !!process.env.INNGEST_EVENT_KEY,
  functionsCount: allFunctions.length,
  signingKeyLength: process.env.INNGEST_SIGNING_KEY?.length,
})

// For local development with Inngest Dev Server, we need to disable signing key verification
export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: allFunctions,
  streaming: "allow",
  signingKey: isDev ? undefined : process.env.INNGEST_SIGNING_KEY,
  servePath: "/api/inngest"
})
