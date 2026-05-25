/**
 * POST /api/utel/account/configure-webhook
 * Re-configure (or first-time) Utel webhooks for current workspace.
 * Useful when initial connect succeeded but webhook PUT failed.
 */

import { NextRequest, NextResponse } from "next/server"

import { createHandler } from "@/lib/server/api-utils"
import { reconfigureUtelWebhook } from "@/lib/server/utel/service"

export const POST = createHandler<object>(async (_req: NextRequest, { auth }) => {
  if (auth.membership?.role !== "admin") {
    return NextResponse.json({ error: "Faqat admin sozlashi mumkin" }, { status: 403 })
  }

  const result = await reconfigureUtelWebhook({
    workspaceId: auth.workspace!.id,
  })

  if (!result.success) {
    return NextResponse.json({ error: result.error ?? "Webhook sozlashda xatolik yuz berdi" }, { status: 400 })
  }

  return NextResponse.json({
    data: { webhookUrl: result.webhookUrl ?? null, configured: true },
  })
})
