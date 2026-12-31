import { NextResponse } from "next/server"
import { z } from "zod"

import { withAuth } from "@/lib/server/api-handler"
import { conversationErrorResponse, INVALID_CONVERSATION_INPUT } from "@/lib/server/inbox/conversation-error"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { findTelegramConversation, requestTelegramService } from "@/lib/server/telegram/service-request"

const LIST_TIMEOUT_MS = 30_000

const telegramId = z.string().regex(/^-?\d{1,20}$/)
const querySchema = z.discriminatedUnion("list", [
  z.object({ list: z.literal("stickers"), setId: telegramId.optional(), accessHash: telegramId.optional() }),
  z.object({ list: z.literal("gifs"), q: z.string().trim().max(100).optional(), offset: z.string().max(200).optional() }),
])

/** Akkauntning stikerlari yoki GIF'lar: javob telegram-service/handlers/media-catalog.ts dagidek. */
export const GET = withAuth<{ id: string }>(async (req, auth, params) => {
  if (!(await hasResourceActionForAuth(auth, "inbox", "create"))) {
    return NextResponse.json({ error: "Missing permission: inbox:create" }, { status: 403 })
  }
  const parsed = querySchema.safeParse(Object.fromEntries(req.nextUrl.searchParams))
  if (!parsed.success) {
    return NextResponse.json({ error: INVALID_CONVERSATION_INPUT }, { status: 400 })
  }

  try {
    const { channelAccount } = await findTelegramConversation(auth, params!.id)
    const { list, ...options } = parsed.data
    const response = await requestTelegramService(
      `/${list}`,
      { channelAccountId: channelAccount.id, ...options },
      { signal: AbortSignal.any([req.signal, AbortSignal.timeout(LIST_TIMEOUT_MS)]) }
    )
    return NextResponse.json({ channelAccountId: channelAccount.id, ...(await response.json()) })
  } catch (error) {
    return conversationErrorResponse(error)
  }
})
