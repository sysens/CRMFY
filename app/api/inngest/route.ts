import { serve } from "inngest/next"
import { inngest, allFunctions } from "@/lib/server/inngest"

const isDev = process.env.NODE_ENV !== "production"

// For local development with Inngest Dev Server, we need to disable signing key verification
export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: allFunctions,
  streaming: "allow",
  signingKey: isDev ? undefined : process.env.INNGEST_SIGNING_KEY,
  servePath: "/api/inngest"
})
