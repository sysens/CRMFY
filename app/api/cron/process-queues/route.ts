import { NextRequest, NextResponse } from "next/server"
import { processQueueOnce } from "@/lib/server/queue"
import { logger } from "@/lib/server/logger"
import { sendEmail } from "@/lib/server/email"
import { verifyCronAuth } from "@/lib/server/cron-auth"

export const runtime = "nodejs"
export const maxDuration = 60

async function processEmail(data: {
  to: string
  subject: string
  html: string
}) {
  await sendEmail({
    to: data.to,
    subject: data.subject,
    html: data.html,
  })
}

async function processWebhook(data: {
  url: string
  payload: unknown
  headers?: Record<string, string>
}) {
  const response = await fetch(data.url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...data.headers,
    },
    body: JSON.stringify(data.payload),
  })

  if (!response.ok) {
    throw new Error(`Webhook failed: ${response.status} ${response.statusText}`)
  }
}

async function processAutomation(data: {
  ruleId: string
  workspaceId: string
  entityType: string
  entityId: string
  trigger: string
  payload: Record<string, unknown>
}) {
  logger.info({ ruleId: data.ruleId, entityId: data.entityId }, "Processing automation job")
}

export async function GET(req: NextRequest) {
  const authError = verifyCronAuth(req)
  if (authError) return authError

  const results = {
    email: 0,
    webhook: 0,
    automation: 0,
    errors: [] as string[],
  }

  try {
    results.email = await processQueueOnce("email", processEmail, 10)
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error"
    results.errors.push(`email: ${msg}`)
    logger.error({ err }, "Failed to process email queue")
  }

  try {
    results.webhook = await processQueueOnce("webhook", processWebhook, 10)
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error"
    results.errors.push(`webhook: ${msg}`)
    logger.error({ err }, "Failed to process webhook queue")
  }

  try {
    results.automation = await processQueueOnce("automation", processAutomation, 5)
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error"
    results.errors.push(`automation: ${msg}`)
    logger.error({ err }, "Failed to process automation queue")
  }

  const totalProcessed = results.email + results.webhook + results.automation
  
  logger.info({ results }, "Queue processing completed")

  return NextResponse.json({
    success: true,
    processed: totalProcessed,
    details: results,
    timestamp: new Date().toISOString(),
  })
}

export async function POST(req: NextRequest) {
  return GET(req)
}
