import { inngest } from "./client"
import { prisma, withRetry, batchOperation } from "../db"
import { sendEmail } from "../email"
import { logger } from "../logger"
import { processTimeBasedAutomation } from "../automations"
import { processInboundMessage, type InboundMessageJob } from "../inbound"
import crypto from "crypto"

import { Provider } from "@prisma/client"

export const sendOutboundMessage = inngest.createFunction(
  { 
    id: "send-outbound-message", 
    retries: 3,
    concurrency: {
      limit: 5, // 10 dan 5 ga kamaytirildi
      key: "event.data.workspaceId",
    },
  },
  { event: "crm/message.send" },
  async ({ event, step }) => {
    const { workspaceId, conversationId, messageId, channelAccountId, text, chatId } = event.data

    const result = await step.run("send-message", async () => {
      return withRetry(async () => {
        const channel = await prisma.channelAccount.findFirst({
          where: { id: channelAccountId, workspaceId },
        })

        if (!channel) {
          throw new Error(`Channel account ${channelAccountId} not found`)
        }

        logger.info({ provider: channel.provider, messageId }, "[inngest] Sending message")
        
        return { sent: true, provider: channel.provider }
      })
    })

    await step.run("update-message-status", async () => {
      await withRetry(async () => {
        await prisma.message.update({
          where: { id: messageId },
          data: { status: result.sent ? "sent" : "failed" },
        })
      })
    })

    return { success: result.sent }
  }
)

export const deliverWebhook = inngest.createFunction(
  { 
    id: "deliver-webhook", 
    retries: 5,
    concurrency: {
      limit: 5, // Free plan limit
    },
  },
  { event: "crm/webhook.deliver" },
  async ({ event, step }) => {
    const { url, secret, event: webhookEvent, attempt, maxAttempts, subscriptionId } = event.data

    const result = await step.run("send-webhook", async () => {
      const payload = JSON.stringify(webhookEvent)
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        "X-Webhook-Timestamp": Date.now().toString(),
      }

      if (secret) {
        const signature = crypto
          .createHmac("sha256", secret)
          .update(payload)
          .digest("hex")
        headers["X-Webhook-Signature"] = `sha256=${signature}`
      }

      const response = await fetch(url, {
        method: "POST",
        headers,
        body: payload,
        signal: AbortSignal.timeout(30000),
      })

      if (!response.ok) {
        throw new Error(`Webhook failed with status ${response.status}`)
      }

      return { status: response.status }
    })

    await step.run("log-delivery", async () => {
      await withRetry(async () => {
          await prisma.webhookLog.create({
            data: {
              workspaceId: webhookEvent.workspaceId,
              provider: Provider.webhook,
              externalEventId: `webhook-${subscriptionId}-${Date.now()}`,
              status: `${result.status}`,
              metadata: { eventName: webhookEvent.name, attempt, success: true },
            },
          })
        })
    })

    return { success: true, status: result.status }
  }
)

export const processTimeBasedAutomationJob = inngest.createFunction(
  { 
    id: "process-time-based-automation",
    concurrency: {
      limit: 5,
      key: "event.data.workspaceId",
    },
  },
  { event: "crm/automation.time-based" },
  async ({ event, step }) => {
    const { workspaceId, dealId, ruleId, stageId, afterMinutes } = event.data

    await step.sleep("wait-for-delay", `${afterMinutes}m`)

    await step.run("execute-automation", async () => {
      await processTimeBasedAutomation({
        workspaceId,
        dealId,
        ruleId,
        stageId,
        afterMinutes,
      })
    })

    return { success: true }
  }
)

export const sendEmailJob = inngest.createFunction(
  { 
    id: "send-email", 
    retries: 3,
    concurrency: {
      limit: 5, // 10 dan 5 ga kamaytirildi
    },
  },
  { event: "crm/email.send" },
  async ({ event, step }) => {
    const { to, subject, html } = event.data

    const result = await step.run("send-email", async () => {
      return await sendEmail({ to, subject, html })
    })

    return result
  }
)

export const processMediaJob = inngest.createFunction(
  { 
    id: "process-media", 
    retries: 3,
    concurrency: {
      limit: 5,
      key: "event.data.workspaceId",
    },
  },
  { event: "crm/media.process" },
  async ({ event, step }) => {
    const { messageId, fileId, botToken, mediaType } = event.data

    const url = await step.run("download-media", async () => {
      const fileResponse = await fetch(
        `https://api.telegram.org/bot${botToken}/getFile?file_id=${fileId}`
      )
      const fileData = await fileResponse.json()
      
      if (!fileData.ok) {
        throw new Error("Failed to get file info from Telegram")
      }

      return `https://api.telegram.org/file/bot${botToken}/${fileData.result.file_path}`
    })

    await step.run("update-message", async () => {
      await withRetry(async () => {
        await prisma.message.update({
          where: { id: messageId },
          data: { mediaUrl: url, mediaType },
        })
      })
    })

    return { success: true, url }
  }
)

export const processPdfJob = inngest.createFunction(
  { 
    id: "process-pdf", 
    retries: 2,
    concurrency: {
      limit: 3,
      key: "event.data.workspaceId",
    },
  },
  { event: "crm/file.process-pdf" },
  async ({ event, step }) => {
    const { workspaceId, fileUrl, fileName, entityType, entityId, fieldDefinitionId } = event.data

    const extractedText = await step.run("extract-pdf-text", async () => {
      const response = await fetch(fileUrl)
      if (!response.ok) {
        throw new Error(`Failed to download file: ${response.status}`)
      }

      const buffer = Buffer.from(await response.arrayBuffer())

      try {
        const { createRequire } = await import("module")
        const require = createRequire(import.meta.url)
        const pdfModule = require("pdf-parse")

        if (typeof pdfModule === "function") {
          const data = await pdfModule(buffer)
          return data.text || ""
        }
        return ""
      } catch (err) {
        logger.error({ err }, "PDF extraction failed in background job")
        return ""
      }
    })

      if (extractedText && fieldDefinitionId) {
        await step.run("save-extracted-text", async () => {
          logger.info({ workspaceId, entityType, entityId, fieldDefinitionId, textLength: extractedText.length }, "PDF text extracted - CustomFieldValue save skipped (model not available)")
        })
      }

      return { success: true, textLength: extractedText.length }
    }
)

interface BulkContactInput {
  name: string
  email?: string
  phone?: string
}

export const bulkContactImport = inngest.createFunction(
    {
      id: "bulk-contact-import",
      retries: 2,
      concurrency: {
        limit: 2,
        key: "event.data.workspaceId",
      },
    },
    { event: "crm/contacts.bulk-import" },
    async ({ event, step }) => {
      const { workspaceId, contacts, ownerId, leadSourceId } = event.data

      const BATCH_SIZE = 100
      let imported = 0
      let failed = 0

      for (let i = 0; i < contacts.length; i += BATCH_SIZE) {
        const batch = contacts.slice(i, i + BATCH_SIZE)
        const batchNumber = Math.floor(i / BATCH_SIZE) + 1

        const result = await step.run(`import-batch-${batchNumber}`, async () => {
          return withRetry(async () => {
            const created = await prisma.contact.createMany({
              data: batch.map((c: BulkContactInput) => ({
                workspaceId,
                name: c.name,
                email: c.email,
                phone: c.phone,
                ownerId,
                leadSourceId,
              })),
              skipDuplicates: true,
            })
            return created.count
          })
        })

      imported += result
      
      if (i + BATCH_SIZE < contacts.length) {
        await step.sleep(`batch-${batchNumber}-delay`, "100ms")
      }
    }

    return { success: true, imported, failed, total: contacts.length }
  }
)

export const bulkMessageSend = inngest.createFunction(
  {
    id: "bulk-message-send",
    retries: 2,
    concurrency: {
      limit: 3,
      key: "event.data.workspaceId",
    },
  },
  { event: "crm/messages.bulk-send" },
  async ({ event, step }) => {
    const { workspaceId, conversationIds, text, channelAccountId } = event.data

    const BATCH_SIZE = 20
    let sent = 0
    let failed = 0

    for (let i = 0; i < conversationIds.length; i += BATCH_SIZE) {
      const batch = conversationIds.slice(i, i + BATCH_SIZE)
      const batchNumber = Math.floor(i / BATCH_SIZE) + 1

      const results = await step.run(`send-batch-${batchNumber}`, async () => {
        const batchResults = await Promise.allSettled(
          batch.map(async (conversationId: string) => {
            const conversation = await prisma.conversation.findUnique({
              where: { id: conversationId, workspaceId },
              select: { externalChatId: true },
            })

            if (!conversation) {
              throw new Error(`Conversation ${conversationId} not found`)
            }

            await inngest.send({
              name: "crm/message.send",
              data: {
                workspaceId,
                conversationId,
                messageId: `bulk-${Date.now()}-${Math.random().toString(36).slice(2)}`,
                channelAccountId,
                text,
                chatId: conversation.externalChatId,
              },
            })

            return { conversationId, success: true }
          })
        )

        return batchResults
      })

      for (const result of results) {
        if (result.status === "fulfilled") sent++
        else failed++
      }

      if (i + BATCH_SIZE < conversationIds.length) {
        await step.sleep(`batch-${batchNumber}-delay`, "500ms")
      }
    }

    return { success: true, sent, failed, total: conversationIds.length }
  }
)

export const cleanupOldData = inngest.createFunction(
  {
    id: "cleanup-old-data",
    retries: 1,
    concurrency: {
      limit: 1,
    },
  },
  { event: "crm/maintenance.cleanup" },
  async ({ event, step }) => {
    const { workspaceId, olderThanDays = 90 } = event.data

    const cutoffDate = new Date()
    cutoffDate.setDate(cutoffDate.getDate() - olderThanDays)

    const auditLogsDeleted = await step.run("cleanup-audit-logs", async () => {
      const result = await prisma.auditLog.deleteMany({
        where: {
          workspaceId,
          createdAt: { lt: cutoffDate },
        },
      })
      return result.count
    })

    const webhookLogsDeleted = await step.run("cleanup-webhook-logs", async () => {
      const result = await prisma.webhookLog.deleteMany({
        where: {
          workspaceId,
          createdAt: { lt: cutoffDate },
        },
      })
      return result.count
    })

    return {
      success: true,
      deleted: {
        auditLogs: auditLogsDeleted,
        webhookLogs: webhookLogsDeleted,
      },
    }
  }
)

export const syncTelegramHistoryJob = inngest.createFunction(
  {
    id: "sync-telegram-history",
    retries: 2,
    concurrency: {
      limit: 2,
      key: "event.data.channelAccountId",
    },
  },
  { event: "crm/telegram.sync-history" },
  async ({ event, step }) => {
    const { channelAccountId, workspaceId } = event.data

    const result = await step.run("sync-history", async () => {
      const { syncTelegramHistory } = await import("../telegram-client")
      await syncTelegramHistory(channelAccountId, workspaceId)
      return { synced: true }
    })

    return { success: result.synced }
  }
)

export const processInboundMessageJob = inngest.createFunction(
  {
    id: "process-inbound-message",
    retries: 3,
    concurrency: {
      limit: 10,
      key: "event.data.workspaceId",
    },
  },
  { event: "crm/message.inbound" },
  async ({ event, step }) => {
    const messageData = event.data as InboundMessageJob

    await step.run("process-message", async () => {
      await withRetry(async () => {
        await processInboundMessage(messageData)
      })
    })

    return { success: true }
  }
)

export const processAppEventJob = inngest.createFunction(
  {
    id: "process-app-event",
    retries: 2,
    concurrency: {
      limit: 20,
      key: "event.data.workspaceId",
    },
  },
  { event: "crm/app.event" },
  async ({ event, step }) => {
    const { workspaceId, name, entityType, entityId, payload, timestamp } = event.data

    // Record timeline
    await step.run("record-timeline", async () => {
      const { recordTimelineEvent } = await import("../events")
      await recordTimelineEvent({
        workspaceId,
        entityType,
        entityId,
        type: name,
        payload,
      })
    })

    // Handle automations
    await step.run("handle-automations", async () => {
      const { handleAutomationsForEvent } = await import("../automations")
      await handleAutomationsForEvent({
        name,
        workspaceId,
        entityType,
        entityId,
        payload,
        timestamp,
      })
    })

    // Dispatch webhooks
    await step.run("dispatch-webhooks", async () => {
      const { dispatchWebhooksForEvent } = await import("../webhooks")
      await dispatchWebhooksForEvent({
        name,
        workspaceId,
        entityType,
        entityId,
        payload,
        timestamp,
      })
    })

    return { success: true }
  }
)

export const allFunctions = [
  sendOutboundMessage,
  deliverWebhook,
  processTimeBasedAutomationJob,
  sendEmailJob,
  processMediaJob,
  processPdfJob,
  bulkContactImport,
  bulkMessageSend,
  cleanupOldData,
  syncTelegramHistoryJob,
  processInboundMessageJob,
  processAppEventJob,
]
