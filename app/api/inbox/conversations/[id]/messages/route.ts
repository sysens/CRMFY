import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { withAuth } from "@/lib/server/api-handler"
import { resolveAllowedOutboundAttachmentUrl } from "@/lib/server/inbox/attachment-url"
import { conversationErrorResponse, INVALID_CONVERSATION_INPUT } from "@/lib/server/inbox/conversation-error"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { MAX_MESSAGE_ATTACHMENTS } from "@/lib/shared/upload-policy"
import { conversationMessageService } from "@/lib/server/services/conversation-message.service"

interface RouteParamsResolved {
  id: string
}

export const GET = withAuth<RouteParamsResolved>(async (req, auth, params) => {
  if (!(await hasResourceActionForAuth(auth, "inbox", "view"))) {
    return NextResponse.json({ error: "Missing permission: inbox:view" }, { status: 403 })
  }

  const url = new URL(req.url)
  const limitRaw = Math.trunc(Number(url.searchParams.get("limit") ?? "50"))
  const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 100) : 50
  const cursor = url.searchParams.get("cursor") ?? undefined
  const mediaOnly = url.searchParams.has("media")
  try {
    const result = await conversationMessageService.listMessages(auth, params!.id, limit, cursor, mediaOnly)
    return NextResponse.json(result)
  } catch (error) {
    return conversationErrorResponse(error, 500)
  }
})

const sendSchema = z.object({
  text: z.string().trim().max(4096, "Xabar juda uzun: ko'pi bilan 4096 belgi yuborish mumkin").optional().default(""),
  attachments: z
    .array(
      z.object({
        url: z.string().url(),
        mediaType: z.string().trim().min(1).max(255),
        fileName: z.string().trim().min(1).max(255).optional().nullable(),
      })
    )
    .max(MAX_MESSAGE_ATTACHMENTS, `Bitta xabarga ko'pi bilan ${MAX_MESSAGE_ATTACHMENTS} ta fayl biriktirish mumkin`)
    .optional()
    .default([]),
}).refine((value) => value.text.length > 0 || value.attachments.length > 0, {
  message: "Message text or attachment is required",
})

export const POST = withAuth<RouteParamsResolved>(async (req, auth, params) => {
  if (!(await hasResourceActionForAuth(auth, "inbox", "create"))) {
    return NextResponse.json({ error: "Missing permission: inbox:create" }, { status: 403 })
  }

  const parsed = sendSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    // Uzunlik/soni chegarasi operatorga tushunarli bo'lishi kerak; qolgan xatolar texnik
    const limitIssue = parsed.error.issues.find((issue) => issue.code === "too_big" && issue.path.length === 1)
    return NextResponse.json(
      { error: limitIssue?.message ?? INVALID_CONVERSATION_INPUT, issues: parsed.error.flatten() },
      { status: 400 }
    )
  }

  // SSRF himoyasi: ilova URL'lari keyin server tomonida yuklab olinadi, shuning uchun
  // faqat o'z storage'imizdagi (joriy workspace) fayllarga ruxsat beriladi.
  const attachments: typeof parsed.data.attachments = []
  for (const attachment of parsed.data.attachments) {
    // Telegram'dagi stiker/GIF yuklab olinmaydi; qaysi akkauntniki ekanini suhbat topilgach servis tekshiradi.
    if (attachment.url.startsWith("tg://")) {
      attachments.push(attachment)
      continue
    }
    const safeUrl = resolveAllowedOutboundAttachmentUrl(attachment.url, auth.workspace.id)
    if (!safeUrl) {
      return NextResponse.json({ error: "Faylni qaytadan biriktiring: bu havoladagi faylni yuborib bo'lmaydi." }, { status: 400 })
    }
    attachments.push({ ...attachment, url: safeUrl })
  }

  try {
    const result = await conversationMessageService.sendMessage(
      auth,
      params!.id,
      { ...parsed.data, attachments },
      req.nextUrl.origin
    )
    return NextResponse.json(result)
  } catch (error) {
    return conversationErrorResponse(error)
  }
})
