import crypto from "crypto"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { hasPermissionForAuth } from "@/lib/server/permissions"
import { validateCsrfToken } from "@/lib/server/csrf"
import { isSupportedWebhookEventPattern, validateWebhookTargetUrl } from "@/lib/server/webhooks"

function toEventList(eventsJson: unknown): string[] {
  return Array.isArray(eventsJson)
    ? eventsJson.filter((value): value is string => typeof value === "string")
    : []
}

const updateSchema = z.object({
  url: z.string().trim().url("Webhook manzili noto'g'ri").max(2048, "Webhook manzili juda uzun").superRefine((url, ctx) => {
    const validation = validateWebhookTargetUrl(url)
    if (!validation.ok) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: validation.error })
    }
  }).optional(),
  events: z.array(z.string().trim().min(1).max(100)).min(1, "Kamida bitta voqeani tanlang").max(100).refine(
    (events) => events.every((event) => isSupportedWebhookEventPattern(event)),
    { message: "Tanlangan voqealardan biri qo'llab-quvvatlanmaydi" }
  ).optional(),
  enabled: z.boolean().optional(),
  regenerateSecret: z.boolean().optional(),
})

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Sessiya muddati tugadi, qayta kiring" }, { status: 401 })
  if (!(await hasPermissionForAuth(auth, "workspace:manage"))) {
    return NextResponse.json({ error: "Sizda bu amalni bajarish huquqi yo'q." }, { status: 403 })
  }

  const { id } = await params

  const subscription = await prisma.webhookSubscription.findFirst({
    where: { id, workspaceId: auth.workspace.id },
  })

  if (!subscription) {
    return NextResponse.json({ error: "Webhook obunasi topilmadi" }, { status: 404 })
  }

  return NextResponse.json({
    webhookSubscription: {
      id: subscription.id,
      url: subscription.url,
      secret: subscription.secret,
      events: toEventList(subscription.eventsJson),
      enabled: subscription.enabled,
      createdAt: subscription.createdAt,
    },
  })
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Sessiya muddati tugadi, qayta kiring" }, { status: 401 })
  if (!(await hasPermissionForAuth(auth, "workspace:manage"))) {
    return NextResponse.json({ error: "Sizda bu amalni bajarish huquqi yo'q." }, { status: 403 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  const { id } = await params
  const workspaceId = auth.workspace.id

  const existing = await prisma.webhookSubscription.findFirst({
    where: { id, workspaceId },
  })
  if (!existing) {
    return NextResponse.json({ error: "Webhook obunasi topilmadi" }, { status: 404 })
  }

  const parsed = updateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0].message, issues: parsed.error.flatten() }, { status: 400 })
  }

  const { url, events, enabled, regenerateSecret } = parsed.data

  const updateData: {
    url?: string
    eventsJson?: string[]
    enabled?: boolean
    secret?: string
  } = {}

  if (url !== undefined) updateData.url = url
  if (events !== undefined) updateData.eventsJson = Array.from(new Set(events))
  if (enabled !== undefined) updateData.enabled = enabled
  if (regenerateSecret) updateData.secret = crypto.randomBytes(32).toString("hex")

  const subscription = await prisma.webhookSubscription.update({
    where: { id, workspaceId },
    data: updateData,
  })

  return NextResponse.json({
    webhookSubscription: {
      id: subscription.id,
      url: subscription.url,
      secret: subscription.secret,
      events: toEventList(subscription.eventsJson),
      enabled: subscription.enabled,
      createdAt: subscription.createdAt,
    },
  })
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Sessiya muddati tugadi, qayta kiring" }, { status: 401 })
  if (!(await hasPermissionForAuth(auth, "workspace:manage"))) {
    return NextResponse.json({ error: "Sizda bu amalni bajarish huquqi yo'q." }, { status: 403 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  const { id } = await params

  const existing = await prisma.webhookSubscription.findFirst({
    where: { id, workspaceId: auth.workspace.id },
  })
  if (!existing) {
    return NextResponse.json({ error: "Webhook obunasi topilmadi" }, { status: 404 })
  }

  await prisma.webhookSubscription.deleteMany({ where: { id, workspaceId: auth.workspace.id } })

  return NextResponse.json({ success: true })
}
