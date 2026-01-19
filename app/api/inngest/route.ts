import { serve } from "inngest/next"
import { inngest, allFunctions } from "@/lib/server/inngest"

export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: allFunctions,
  signingKey: process.env.INNGEST_SIGNING_KEY,
})
