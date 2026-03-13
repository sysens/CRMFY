import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/server/db"
import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { hasPermissionForAuth } from "@/lib/server/permissions"
import { Direction, MessageStatus, Provider } from "@/lib/shared/prisma-enums"
import { logger } from "@/lib/server/logger"

const bulkMessageSchema = z.object({
  contactIds: z.array(z.string()).min(1).max(100),
  text: z.string().min(1).max(4096),
  provider: z.nativeEnum(Provider).optional(),
})

interface SendResult {
  contactId: string
  success: boolean
  error?: string
  messageId?: string
  conversationId?: string
}

interface BulkMessageContact {
  id: string
  conversations: Array<{
    id: string
    channelAccountId: string
    externalChatId: string
    channelAccount: {
      id: string
      provider: Provider
      accessTokenEncrypted: string | null
      externalId: string | null
    } | null
  }>
}

type TelegramMessagingModule = typeof import("@/lib/server/telegram-client")
type WhatsAppClientModule = typeof import("@/lib/server/whatsapp-client")
type WhatsAppServiceModule = typeof import("@/lib/server/whatsapp-service")
type MetaMessagingModule = typeof import("@/lib/server/services/meta/meta-messaging.service")

async function loadTelegramMessagingModule(): Promise<TelegramMessagingModule> {
  return import("@/lib/server/telegram-client")
}

async function loadWhatsAppClientModule(): Promise<WhatsAppClientModule> {
  return import("@/lib/server/whatsapp-client")
}

async function loadWhatsAppServiceModule(): Promise<WhatsAppServiceModule> {
  return import("@/lib/server/whatsapp-service")
}

async function loadMetaMessagingModule(): Promise<MetaMessagingModule> {
  return import("@/lib/server/services/meta/meta-messaging.service")
}

async function sendMessageByProvider(
  provider: Provider,
  channelAccountId: string,
  externalChatId: string,
  text: string,
  accessTokenEncrypted?: string | null,
  externalId?: string | null
): Promise<{ messageId?: string }> {
  switch (provider) {
    case Provider.telegram: {
      const { sendTelegramMessage } = await loadTelegramMessagingModule()
      const tgResult = await sendTelegramMessage(channelAccountId, externalChatId, text)
      return { messageId: tgResult.id }
    }
    
    case Provider.whatsapp: {
      const { isWhatsAppServiceConfigured, sendWhatsAppMessageViaService } = await loadWhatsAppServiceModule()
      if (isWhatsAppServiceConfigured()) {
        const waResult = await sendWhatsAppMessageViaService(channelAccountId, externalChatId, text)
        return { messageId: waResult.messageId }
      }

      const { sendWhatsAppMessage } = await loadWhatsAppClientModule()
      const waResult = await sendWhatsAppMessage(channelAccountId, externalChatId, text)
      return { messageId: waResult?.key?.id }
    }
    
    case Provider.instagram: {
      const { sendInstagramMessage } = await loadMetaMessagingModule()
      if (!accessTokenEncrypted || !externalId) {
        throw new Error("Instagram credentials not configured")
      }
      const igResult = await sendInstagramMessage(externalId, externalChatId, text, accessTokenEncrypted)
      return { messageId: igResult.message_id }
    }
    
    case Provider.facebook: {
      const { sendFacebookMessage } = await loadMetaMessagingModule()
      if (!accessTokenEncrypted || !externalId) {
        throw new Error("Facebook credentials not configured")
      }
      const fbResult = await sendFacebookMessage(externalId, externalChatId, text, accessTokenEncrypted)
      return { messageId: fbResult.message_id }
    }
    
    default:
      throw new Error(`Unsupported provider: ${provider}`)
  }
}

const BATCH_SIZE = 10

export async function POST(req: NextRequest) {
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  if (!auth.membership) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const [canViewContacts, canSendBulkMessages] = await Promise.all([
    hasPermissionForAuth(auth, "contacts:view_all"),
    hasPermissionForAuth(auth, "inbox:create_all"),
  ])

  if (!canViewContacts) {
    return NextResponse.json({ error: "Forbidden: Missing permission contacts:view_all" }, { status: 403 })
  }
  if (!canSendBulkMessages) {
    return NextResponse.json({ error: "Forbidden: Missing permission inbox:create_all" }, { status: 403 })
  }

  const parsed = bulkMessageSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const { contactIds, text, provider: preferredProvider } = parsed.data
  const workspaceId = auth.workspace.id

  const contacts = (await prisma.contact.findMany({
    where: {
      id: { in: contactIds },
      workspaceId,
      deletedAt: null,
    },
    include: {
      identities: true,
      conversations: {
        where: { deletedAt: null },
        orderBy: { lastMessageAt: "desc" },
        take: 1,
        include: { 
          channelAccount: {
            select: {
              id: true,
              provider: true,
              accessTokenEncrypted: true,
              externalId: true,
            }
          }
        },
      },
    },
  })) as BulkMessageContact[]

  const results: SendResult[] = []
  let successCount = 0
  let errorCount = 0

  for (let i = 0; i < contacts.length; i += BATCH_SIZE) {
    const batch = contacts.slice(i, i + BATCH_SIZE)
    
    const batchResults = await Promise.allSettled(
      batch.map(async (contact): Promise<SendResult> => {
        const convo = contact.conversations[0]
        if (!convo || !convo.channelAccount) {
          return { contactId: contact.id, success: false, error: "No conversation found" }
        }

        const provider = convo.channelAccount.provider
        if (preferredProvider && provider !== preferredProvider) {
          return { 
            contactId: contact.id, 
            success: false, 
            error: `Provider mismatch: expected ${preferredProvider}, got ${provider}` 
          }
        }

        const { messageId } = await sendMessageByProvider(
          provider,
          convo.channelAccountId,
          convo.externalChatId,
          text,
          convo.channelAccount.accessTokenEncrypted,
          convo.channelAccount.externalId
        )
        
        return { 
          contactId: contact.id, 
          success: true, 
          messageId, 
          conversationId: convo.id 
        }
      })
    )

    const successfulMessages: {
      workspaceId: string
      conversationId: string
      direction: Direction
      externalMessageId: string | undefined
      text: string
      status: MessageStatus
    }[] = []

    for (const result of batchResults) {
      if (result.status === "fulfilled") {
        const value = result.value
        results.push(value)
        
        if (value.success && value.conversationId) {
          successCount++
          successfulMessages.push({
            workspaceId,
            conversationId: value.conversationId,
            direction: Direction.out,
            externalMessageId: value.messageId,
            text,
            status: MessageStatus.sent,
          })
        } else {
          errorCount++
        }
      } else {
        const contact = batch[batchResults.indexOf(result)]
        const errorMessage = result.reason instanceof Error ? result.reason.message : "Unknown error"
        logger.error({ err: result.reason, contactId: contact.id, workspaceId }, "Failed to send bulk message")
        results.push({ contactId: contact.id, success: false, error: errorMessage })
        errorCount++
      }
    }

    if (successfulMessages.length > 0) {
      await prisma.message.createMany({
        data: successfulMessages,
      })
    }
  }

  return NextResponse.json({ 
    successCount, 
    errorCount, 
    total: contacts.length,
    results 
  })
}
