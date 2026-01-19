import { NextRequest, NextResponse } from "next/server"
import { processQueueOnce } from "@/lib/server/queue"
import { logger } from "@/lib/server/logger"
import { sendEmail } from "@/lib/server/email"
import { prisma } from "@/lib/server/db"
import { uploadToR2 } from "@/lib/server/storage"
import { verifyCronAuth } from "@/lib/server/cron-auth"

export const runtime = "nodejs"
export const maxDuration = 60

async function processTelegramMedia(data: {
  channelAccountId: string
  workspaceId: string
  conversationId: string
  messageId: string
  fileId: string
  fileName: string
  mediaType: string
  botToken: string
}) {
  const fileUrl = `https://api.telegram.org/bot${data.botToken}/getFile?file_id=${data.fileId}`
  const fileResponse = await fetch(fileUrl)
  const fileData = await fileResponse.json()
  
  if (!fileData.ok || !fileData.result?.file_path) {
    throw new Error("Failed to get file path from Telegram")
  }

  const downloadUrl = `https://api.telegram.org/file/bot${data.botToken}/${fileData.result.file_path}`
  const mediaResponse = await fetch(downloadUrl)
  const buffer = Buffer.from(await mediaResponse.arrayBuffer())

  const key = `workspaces/${data.workspaceId}/messages/${data.messageId}/${data.fileName}`
  const url = await uploadToR2(buffer, key, data.mediaType)

  await prisma.message.update({
    where: { id: data.messageId },
    data: {
      mediaUrl: url,
      mediaType: data.mediaType,
    },
  })
}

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
    telegramMedia: 0,
    email: 0,
    webhook: 0,
    automation: 0,
    errors: [] as string[],
  }

  try {
    results.telegramMedia = await processQueueOnce("telegram-media", processTelegramMedia, 5)
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error"
    results.errors.push(`telegram-media: ${msg}`)
    logger.error({ err }, "Failed to process telegram-media queue")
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

  const totalProcessed = results.telegramMedia + results.email + results.webhook + results.automation
  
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
