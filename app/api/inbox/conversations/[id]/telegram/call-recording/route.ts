import { NextResponse } from "next/server"
import { z } from "zod"

import { withAuth } from "@/lib/server/api-handler"
import { conversationErrorResponse, INVALID_CONVERSATION_INPUT } from "@/lib/server/inbox/conversation-error"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { rateLimit } from "@/lib/server/rate-limit"
import { scanFile } from "@/lib/server/scanner"
import { attachCallRecording, CALL_RECORDING_TYPE } from "@/lib/server/telegram/call-recording"
import { findTelegramConversation } from "@/lib/server/telegram/service-request"
import { MAX_UPLOAD_FILE_SIZE_BYTES } from "@/lib/shared/upload-policy"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const querySchema = z.object({ answeredAt: z.coerce.number().int().positive().max(4_000_000_000) })

/** CRM'dan qilingan qo'ng'iroqning brauzerda yozilgan ovozini qabul qiladi. */
export const POST = withAuth<{ id: string }>(async (req, auth, params) => {
  if (!(await hasResourceActionForAuth(auth, "inbox", "create"))) {
    return NextResponse.json({ error: "Missing permission: inbox:create" }, { status: 403 })
  }
  const limiter = await rateLimit({ key: `telegram-call-recording:${auth.user.id}`, limit: 20, windowSeconds: 60 })
  if (!limiter.isAllowed) {
    return NextResponse.json({ error: "Juda ko'p so'rov yuborildi. Bir daqiqadan keyin urinib ko'ring." }, { status: 429 })
  }
  const parsed = querySchema.safeParse(Object.fromEntries(req.nextUrl.searchParams))
  if (!parsed.success || req.headers.get("content-type") !== CALL_RECORDING_TYPE) {
    return NextResponse.json({ error: INVALID_CONVERSATION_INPUT }, { status: 400 })
  }
  if (Number(req.headers.get("content-length")) > MAX_UPLOAD_FILE_SIZE_BYTES) {
    return NextResponse.json({ error: "Fayl hajmi juda katta (maksimum 10MB)" }, { status: 400 })
  }

  try {
    const { id: conversationId } = await findTelegramConversation(auth, params!.id)
    const recording = Buffer.from(await req.arrayBuffer())
    const scan = await scanFile(recording, "call.ogg")
    if (!scan.safe) return NextResponse.json({ error: scan.error }, { status: 400 })

    const isAttached = await attachCallRecording({
      workspaceId: auth.workspace.id,
      conversationId,
      answeredAt: parsed.data.answeredAt,
      recording,
    })
    if (!isAttached) {
      return NextResponse.json({ error: "Qo'ng'iroq xabari hali Telegram'dan kelmadi." }, { status: 503 })
    }
    return NextResponse.json({ success: true })
  } catch (error) {
    return conversationErrorResponse(error)
  }
})
