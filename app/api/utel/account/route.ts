/**
 * Utel account management API
 *
 * GET    /api/utel/account   — current workspace's Utel account status
 * POST   /api/utel/account   — connect a new Utel account (email/password/subdomain)
 * DELETE /api/utel/account   — disconnect current Utel account
 */

import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { createHandler } from "@/lib/server/api-utils"
import {
  connectUtelAccount,
  disconnectUtelAccount,
  getUtelAccountStatus,
} from "@/lib/server/utel/service"
import { utelCredentialsSchema } from "@/lib/server/utel/types"

// ============================================
// GET — current status
// ============================================

export const GET = createHandler<object>(async (_req: NextRequest, { auth }) => {
  if (auth.membership?.role !== "admin") {
    return NextResponse.json({ error: "Faqat admin ko'ra oladi" }, { status: 403 })
  }

  const status = await getUtelAccountStatus({ workspaceId: auth.workspace!.id })
  return NextResponse.json({ data: status })
})

// ============================================
// POST — connect new account
// ============================================

const connectSchema = utelCredentialsSchema.extend({
  name: z.string().optional(),
  defaultExtension: z.string().optional(),
  defaultOwnerUserId: z.string().optional(),
  events: z
    .array(
      z.enum([
        "call_started",
        "call_ended",
        "dial_started",
        "dial_answered",
        "dial_ended",
        "call_transferred",
        "call_saved",
      ]),
    )
    .optional(),
})

export const POST = createHandler<object>(async (req: NextRequest, { auth }) => {
  const body = await req.json().catch(() => null)
  const parsed = connectSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Validatsiya xatosi", issues: parsed.error.flatten() },
      { status: 400 },
    )
  }

  // Only workspace admins should connect channels — check membership role
  if (auth.membership?.role !== "admin") {
    return NextResponse.json({ error: "Faqat admin ulanishi mumkin" }, { status: 403 })
  }

  const result = await connectUtelAccount({
    workspaceId: auth.workspace!.id,
    subdomain: parsed.data.subdomain,
    email: parsed.data.email,
    password: parsed.data.password,
    name: parsed.data.name,
    defaultExtension: parsed.data.defaultExtension,
    defaultOwnerUserId: parsed.data.defaultOwnerUserId,
    events: parsed.data.events,
  })

  if (!result.success) {
    return NextResponse.json({ error: result.error ?? "Utel ulanishida xatolik yuz berdi" }, { status: 400 })
  }

  return NextResponse.json({
    data: {
      utelAccountId: result.utelAccountId ?? null,
      channelAccountId: result.channelAccountId ?? null,
      webhookUrl: result.webhookUrl ?? null,
      warning: result.error ?? null, // non-fatal warning (e.g. webhook config failed)
    },
  })
})

// ============================================
// DELETE — disconnect
// ============================================

export const DELETE = createHandler<object>(async (req: NextRequest, { auth }) => {
  if (auth.membership?.role !== "admin") {
    return NextResponse.json({ error: "Faqat admin uza olishi mumkin" }, { status: 403 })
  }

  const status = await getUtelAccountStatus({ workspaceId: auth.workspace!.id })
  if (!status) {
    return NextResponse.json({ error: "Utel akkaunt ulanmagan" }, { status: 404 })
  }

  const result = await disconnectUtelAccount({
    workspaceId: auth.workspace!.id,
    channelAccountId: status.channelAccountId,
  })

  if (!result.success) {
    return NextResponse.json({ error: result.error ?? "Utel uzishda xatolik yuz berdi" }, { status: 400 })
  }

  return NextResponse.json({ data: { disconnected: true } })
})
