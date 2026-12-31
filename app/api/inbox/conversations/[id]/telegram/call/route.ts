import { NextResponse } from "next/server"

import { withAuth } from "@/lib/server/api-handler"
import { conversationErrorResponse } from "@/lib/server/inbox/conversation-error"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { rateLimit } from "@/lib/server/rate-limit"
import { findTelegramConversation, requestTelegramService } from "@/lib/server/telegram/service-request"

export const dynamic = "force-dynamic"

/**
 * Mijozga Telegram orqali qo'ng'iroq qiladi. Javob qo'ng'iroq tugaguncha ochiq turadi va uning
 * holatini qatorma-qator (NDJSON) aytib boradi; brauzer uni uzsa, qo'ng'iroq ham tugaydi.
 */
export const POST = withAuth<{ id: string }>(async (req, auth, params) => {
  if (!(await hasResourceActionForAuth(auth, "inbox", "create"))) {
    return NextResponse.json({ error: "Missing permission: inbox:create" }, { status: 403 })
  }
  const limiter = await rateLimit({ key: `telegram-call:${auth.user.id}`, limit: 10, windowSeconds: 60 })
  if (!limiter.isAllowed) {
    return NextResponse.json({ error: "Juda ko'p qo'ng'iroq qilindi. Bir daqiqadan keyin urinib ko'ring." }, { status: 429 })
  }

  try {
    const { channelAccount, externalChatId } = await findTelegramConversation(auth, params!.id)
    const response = await requestTelegramService(
      "/call",
      { channelAccountId: channelAccount.id, chatId: externalChatId },
      { method: "POST", signal: req.signal }
    )
    return new NextResponse(response.body, {
      headers: {
        "Content-Type": "application/x-ndjson",
        "Cache-Control": "no-store, no-transform",
        // Nginx qatorlarni yig'ib turmasin
        "X-Accel-Buffering": "no",
      },
    })
  } catch (error) {
    return conversationErrorResponse(error)
  }
})
