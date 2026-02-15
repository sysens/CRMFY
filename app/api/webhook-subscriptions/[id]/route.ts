import crypto from "crypto"
import { Role } from "@prisma/client"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { hasPermissionForAuth } from "@/lib/server/permissions"
import { requireRole } from "@/lib/server/tenant"
import { validateCsrfToken } from "@/lib/server/csrf"

const ALLOWED_EVENTS = [
  "*",
  "deal.*",
  "deal.created",
  "deal.updated",
  "deal.stage_changed",
  "deal.deleted",
  "contact.*",
  "contact.created",
  "contact.updated",
  "contact.deleted",
  "task.*",
  "task.created",
  "task.completed",
  "task.deleted",
  "message.*",
  "message.received",
  "message.sent",
]

const updateSchema = z.object({
  url: z.string().url().optional(),
  events: z.array(z.string()).min(1).refine(
    (events) => events.every((e) => ALLOWED_EVENTS.includes(e)),
    { message: `Events must be one of: ${ALLOWED_EVENTS.join(", ")}` }
  ).optional(),
  enabled: z.boolean().optional(),
  regenerateSecret: z.boolean().optional(),
})

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!(await hasPermissionForAuth(auth, "workspace:manage"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const { id } = await params

  const subscription = await prisma.webhookSubscription.findFirst({
    where: { id, workspaceId: auth.workspace.id },
  })

  if (!subscription) {
    return NextResponse.json({ error: "Webhook subscription not found" }, { status: 404 })
  }

  return NextResponse.json({
    webhookSubscription: {
      id: subscription.id,
      url: subscription.url,
      secret: subscription.secret,
      events: subscription.eventsJson as string[],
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
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!(await hasPermissionForAuth(auth, "workspace:manage"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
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
    return NextResponse.json({ error: "Webhook subscription not found" }, { status: 404 })
  }

  const parsed = updateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const { url, events, enabled, regenerateSecret } = parsed.data

  const updateData: {
    url?: string
    eventsJson?: string[]
    enabled?: boolean
    secret?: string
  } = {}

  if (url !== undefined) updateData.url = url
  if (events !== undefined) updateData.eventsJson = events
  if (enabled !== undefined) updateData.enabled = enabled
  if (regenerateSecret) updateData.secret = crypto.randomBytes(32).toString("hex")

  const subscription = await prisma.webhookSubscription.update({
    where: { id },
    data: updateData,
  })

  return NextResponse.json({
    webhookSubscription: {
      id: subscription.id,
      url: subscription.url,
      secret: subscription.secret,
      events: subscription.eventsJson as string[],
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
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  try {
    requireRole(auth, Role.admin)
  } catch {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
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
    return NextResponse.json({ error: "Webhook subscription not found" }, { status: 404 })
  }

  await prisma.webhookSubscription.delete({ where: { id } })

  return NextResponse.json({ success: true })
}
