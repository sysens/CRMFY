import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { withAuth } from "@/lib/server/api-handler"
import { resolveAllowedOutboundAttachmentUrl } from "@/lib/server/inbox/attachment-url"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { conversationMessageService } from "@/lib/server/services/conversation-message.service"

interface RouteParamsResolved {
  id: string
}

export const GET = withAuth<RouteParamsResolved>(async (req, auth, params) => {
  if (!(await hasResourceActionForAuth(auth, "inbox", "view"))) {
    return NextResponse.json({ error: "Missing permission: inbox:view" }, { status: 403 })
  }

  const url = new URL(req.url)
  const limitRaw = Number(url.searchParams.get("limit") ?? "50")
  const limit =
    Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(Math.trunc(limitRaw), 100) : 50
  const cursor = url.searchParams.get("cursor") ?? undefined
  try {
    const result = await conversationMessageService.listMessages(auth, params!.id, limit, cursor)
    return NextResponse.json(result)
  } catch (error) {
    const message = error instanceof Error ? error.message : "Conversation not found"
    return NextResponse.json({ error: message }, { status: message === "Forbidden" ? 403 : 404 })
  }
})

const sendSchema = z.object({
  text: z.string().trim().max(4096).optional().default(""),
  attachments: z
    .array(
      z.object({
        url: z.string().url(),
        mediaType: z.string().trim().min(1).max(255),
        fileName: z.string().trim().min(1).max(255).optional().nullable(),
      })
    )
    .max(10)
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
    return NextResponse.json(
      { error: "Invalid body", issues: parsed.error.flatten() },
      { status: 400 }
    )
  }

  // SSRF himoyasi: ilova URL'lari keyin server tomonida yuklab olinadi, shuning uchun
  // faqat o'z storage'imizdagi (joriy workspace) fayllarga ruxsat beriladi.
  const attachments: typeof parsed.data.attachments = []
  for (const attachment of parsed.data.attachments) {
    const safeUrl = resolveAllowedOutboundAttachmentUrl(attachment.url, auth.workspace.id)
    if (!safeUrl) {
      return NextResponse.json({ error: "Attachment URL is not allowed" }, { status: 400 })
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
    const message = error instanceof Error ? error.message : "Failed to send message"
    const status =
      message === "Forbidden"
        ? 403
        : message === "Conversation not found"
          ? 404
          : 400
    return NextResponse.json({ error: message }, { status })
  }
})
