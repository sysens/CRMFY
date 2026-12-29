import crypto from "crypto"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { hasPermissionForAuth } from "@/lib/server/permissions"
import { validateCsrfToken } from "@/lib/server/csrf"
import {
  MAX_WEBHOOK_SUBSCRIPTIONS_PER_WORKSPACE,
  getWebhookSubscriptionAvailableEvents,
  isSupportedWebhookEventPattern,
  validateWebhookTargetUrl,
} from "@/lib/server/webhooks"

type WebhookSubscriptionRow = {
  id: string
  url: string
  eventsJson: unknown
  enabled: boolean
  createdAt: Date
}

function toEventList(eventsJson: unknown): string[] {
  return Array.isArray(eventsJson)
    ? eventsJson.filter((value): value is string => typeof value === "string")
    : []
}

const createSchema = z.object({
  url: z.string().trim().url().max(2048).superRefine((url, ctx) => {
    const validation = validateWebhookTargetUrl(url)
    if (!validation.ok) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: validation.error })
    }
  }),
  events: z.array(z.string().trim().min(1).max(100)).min(1).max(100).refine(
    (events) => events.every((event) => isSupportedWebhookEventPattern(event)),
    { message: "Unsupported event. Use GET /api/webhook-subscriptions → availableEvents" }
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
    events: toEventList(s.eventsJson),
    enabled: s.enabled,
    createdAt: s.createdAt,
  }))

  const availableEvents = getWebhookSubscriptionAvailableEvents()

  return NextResponse.json({
    webhookSubscriptions: mapped,
    availableEvents,
    // Orqaga moslik: eski UI `allowedEvents` ni o'qiydi.
    allowedEvents: availableEvents,
    maxSubscriptions: MAX_WEBHOOK_SUBSCRIPTIONS_PER_WORKSPACE,
  })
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

  const workspaceId = auth.workspace.id
  const existingCount = await prisma.webhookSubscription.count({ where: { workspaceId } })
  if (existingCount >= MAX_WEBHOOK_SUBSCRIPTIONS_PER_WORKSPACE) {
    return NextResponse.json(
      {
        error: `Webhook obunalari soni chegarasiga yetildi (${MAX_WEBHOOK_SUBSCRIPTIONS_PER_WORKSPACE} ta). Keraksizlarini o'chiring.`,
        code: "CONFLICT",
      },
      { status: 409 }
    )
  }

  const { url, events, enabled } = parsed.data
  const secret = crypto.randomBytes(32).toString("hex")

  const subscription = await prisma.webhookSubscription.create({
    data: {
      workspaceId,
      url,
      secret,
      eventsJson: Array.from(new Set(events)),
      enabled,
    },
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
  }, { status: 201 })
}
