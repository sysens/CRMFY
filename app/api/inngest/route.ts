import { serve } from "inngest/next"
import { inngest, allFunctions, cronFunctions } from "@/lib/server/inngest"

const isDev = process.env.NODE_ENV !== "production"
const allInngestFunctions = [...allFunctions, ...cronFunctions]

console.log("[Inngest Route] Environment:", {
  isDev,
  nodeEnv: process.env.NODE_ENV,
  hasSigningKey: !!process.env.INNGEST_SIGNING_KEY,
  hasEventKey: !!process.env.INNGEST_EVENT_KEY,
  functionsCount: allFunctions.length,
  cronFunctionsCount: cronFunctions.length,
  totalFunctions: allInngestFunctions.length,
  signingKeyLength: process.env.INNGEST_SIGNING_KEY?.length,
})

// For local development with Inngest Dev Server, we need to disable signing key verification
export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: allInngestFunctions,
  streaming: "allow",
  signingKey: isDev ? undefined : process.env.INNGEST_SIGNING_KEY,
  servePath: "/api/inngest"
})
