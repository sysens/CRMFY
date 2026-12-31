import { NextResponse } from "next/server"
import { z } from "zod"

import { withAuth } from "@/lib/server/api-handler"
import { conversationErrorResponse, INVALID_CONVERSATION_INPUT } from "@/lib/server/inbox/conversation-error"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { findTelegramConversation, requestTelegramService } from "@/lib/server/telegram/service-request"

const SIGNAL_TIMEOUT_MS = 10_000

const sdp = z.string().max(12_000)
const signalSchema = z.union([
  z.object({ end: z.enum(["hangup", "disconnect"]) }),
  z.object({
    message: z.discriminatedUnion("@type", [
      z.object({ "@type": z.literal("offer"), sdp }),
      z.object({ "@type": z.literal("answer"), sdp }),
      z.object({ "@type": z.literal("candidate"), sdp, mid: z.string().max(100), mline: z.number().int().min(0).max(100) }),
    ]),
  }),
])

/** Brauzerning ulanish xabari (WebRTC) yoki qo'ng'iroqni tugatish */
export const POST = withAuth<{ id: string; callId: string }>(async (req, auth, params) => {
  if (!(await hasResourceActionForAuth(auth, "inbox", "create"))) {
    return NextResponse.json({ error: "Missing permission: inbox:create" }, { status: 403 })
  }
  const parsed = signalSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: INVALID_CONVERSATION_INPUT }, { status: 400 })
  }

  try {
    const { channelAccount } = await findTelegramConversation(auth, params!.id)
    await requestTelegramService(
      "/call/signal",
      { channelAccountId: channelAccount.id, callId: params!.callId },
      { method: "POST", body: JSON.stringify(parsed.data), signal: AbortSignal.timeout(SIGNAL_TIMEOUT_MS) }
    )
    return NextResponse.json({ success: true })
  } catch (error) {
    return conversationErrorResponse(error)
  }
})
