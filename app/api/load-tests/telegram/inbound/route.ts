import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { prisma } from "@/lib/server/db"
import { isAllowedLoadTestWorkspace, isAuthorizedLoadTestRequest } from "@/lib/server/load-test-auth"
import {
  findOrCreateContact,
  recordWebhookLog,
  saveIncomingMessage,
} from "@/lib/server/services/telegram.service"
import { getTelegramAccountDefaultOwnerUserId } from "@/lib/server/telegram-accounts"
import { Provider } from "@/lib/shared/prisma-enums"

const inboundSchema = z.object({
  channelAccountId: z.string().min(1),
  chatId: z.number().int(),
  firstName: z.string().trim().min(1).nullable().optional(),
  lastName: z.string().trim().min(1).nullable().optional(),
  username: z.string().trim().min(1).nullable().optional(),
  text: z.string().trim().min(1),
  messageId: z.number().int().positive(),
  messageAt: z.string().datetime().optional(),
  runId: z.string().trim().min(1).optional(),
})

export async function POST(req: NextRequest) {
  if (!isAuthorizedLoadTestRequest(req.headers)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }

  const rawBody = await req.json().catch(() => null)
  const parsed = inboundSchema.safeParse(rawBody)
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const account = await prisma.channelAccount.findUnique({
    where: { id: parsed.data.channelAccountId },
    select: {
      id: true,
      workspaceId: true,
      provider: true,
      status: true,
    },
  })

  if (!account || account.provider !== Provider.telegram || !["active", "connected"].includes(account.status)) {
    return NextResponse.json({ error: "Telegram channel account not found" }, { status: 404 })
  }

  if (!isAllowedLoadTestWorkspace(account.workspaceId, req.headers)) {
    return NextResponse.json({ error: "Telegram channel account not found" }, { status: 404 })
  }

  const chatId = String(parsed.data.chatId)
  const ownerUserId = await getTelegramAccountDefaultOwnerUserId(account.workspaceId, account.id)
  const contactName =
    parsed.data.username ||
    [parsed.data.firstName, parsed.data.lastName].filter(Boolean).join(" ") ||
    `Telegram ${chatId}`

  const contactId = await findOrCreateContact(
    account.workspaceId,
    chatId,
    contactName,
    parsed.data.username ?? undefined,
    ownerUserId
  )

  const messageDate = parsed.data.messageAt
    ? Math.floor(new Date(parsed.data.messageAt).getTime() / 1000)
    : Math.floor(Date.now() / 1000)

  const result = await saveIncomingMessage({
    workspaceId: account.workspaceId,
    accountId: account.id,
    chatId,
    ownerId: ownerUserId,
    contactId,
    message: {
      message_id: parsed.data.messageId,
      date: messageDate,
      text: parsed.data.text,
      chat: {
        id: parsed.data.chatId,
        first_name: parsed.data.firstName ?? undefined,
        last_name: parsed.data.lastName ?? undefined,
        username: parsed.data.username ?? undefined,
      },
      from: {
        id: parsed.data.chatId,
        first_name: parsed.data.firstName ?? undefined,
        last_name: parsed.data.lastName ?? undefined,
        username: parsed.data.username ?? undefined,
      },
    },
  })

  await recordWebhookLog({
    workspaceId: account.workspaceId,
    externalEventId: parsed.data.runId
      ? `load-test:${parsed.data.runId}:${parsed.data.messageId}`
      : `load-test:${parsed.data.messageId}`,
    status: "processed",
    message: "Telegram load-test inbound message processed",
    metadata: {
      runId: parsed.data.runId ?? null,
      conversationId: result.conversationId,
      messageId: result.messageId,
      chatId,
      channelAccountId: account.id,
    },
  })

  return NextResponse.json({
    success: true,
    conversationId: result.conversationId,
    contactId,
    messageId: result.messageId,
  })
}
