import crypto from "crypto"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { hasPermissionForAuth } from "@/lib/server/permissions"
import { validateCsrfToken } from "@/lib/server/csrf"

type WebhookSubscriptionRow = {
  id: string
  url: string
  eventsJson: string[]
  enabled: boolean
  createdAt: Date
}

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

const createSchema = z.object({
  url: z.string().url(),
  events: z.array(z.string()).min(1).refine(
    (events) => events.every((e) => ALLOWED_EVENTS.includes(e)),
    { message: `Events must be one of: ${ALLOWED_EVENTS.join(", ")}` }
  ),
  enabled: z.boolean().optional().default(true),
})

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!(await hasPermissionForAuth(auth, "workspace:manage"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const subscriptions = (await prisma.webhookSubscription.findMany({
    where: { workspaceId: auth.workspace.id },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      url: true,
      eventsJson: true,
      enabled: true,
      createdAt: true,
    },
  })) as WebhookSubscriptionRow[]

  const mapped = subscriptions.map((s: WebhookSubscriptionRow) => ({
    id: s.id,
    url: s.url,
    events: s.eventsJson as string[],
    enabled: s.enabled,
    createdAt: s.createdAt,
  }))

  return NextResponse.json({ webhookSubscriptions: mapped, allowedEvents: ALLOWED_EVENTS })
}

export async function POST(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!(await hasPermissionForAuth(auth, "workspace:manage"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  const parsed = createSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const { url, events, enabled } = parsed.data
  const secret = crypto.randomBytes(32).toString("hex")

  const subscription = await prisma.webhookSubscription.create({
    data: {
      workspaceId: auth.workspace.id,
      url,
      secret,
      eventsJson: events,
      enabled,
    },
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
  }, { status: 201 })
}
