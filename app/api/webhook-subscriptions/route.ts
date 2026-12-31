import crypto from "crypto"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { getCached } from "@/lib/server/cache"
import { prisma } from "@/lib/server/db"
import { hasPermissionForAuth } from "@/lib/server/permissions"
import { validateCsrfToken } from "@/lib/server/csrf"
import {
  MAX_WEBHOOK_SUBSCRIPTIONS_PER_WORKSPACE,
  getWebhookSubscriptionAvailableEvents,
  isSupportedWebhookEventPattern,
  validateWebhookTargetUrl,
  webhookLastFailureKey,
  webhookRetryingFailureKey,
  type WebhookLastFailure,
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
  url: z.string().trim().url("Webhook manzili noto'g'ri").max(2048, "Webhook manzili juda uzun").superRefine((url, ctx) => {
    const validation = validateWebhookTargetUrl(url)
    if (!validation.ok) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: validation.error })
    }
  }),
  events: z.array(z.string().trim().min(1).max(100)).min(1, "Kamida bitta voqeani tanlang").max(100).refine(
    (events) => events.every((event) => isSupportedWebhookEventPattern(event)),
    { message: "Tanlangan voqealardan biri qo'llab-quvvatlanmaydi" }
  ),
  enabled: z.boolean().optional().default(true),
})

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Sessiya muddati tugadi, qayta kiring" }, { status: 401 })
  if (!(await hasPermissionForAuth(auth, "workspace:manage"))) {
    return NextResponse.json({ error: "Sizda bu amalni bajarish huquqi yo'q." }, { status: 403 })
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

  const mapped = await Promise.all(
    subscriptions.map(async (s: WebhookSubscriptionRow) => ({
      id: s.id,
      url: s.url,
      events: toEventList(s.eventsJson),
      enabled: s.enabled,
      createdAt: s.createdAt,
      lastFailure:
        (await getCached<WebhookLastFailure>(webhookRetryingFailureKey(s.id))) ??
        (await getCached<WebhookLastFailure>(webhookLastFailureKey(s.id))),
    }))
  )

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
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Sessiya muddati tugadi, qayta kiring" }, { status: 401 })
  if (!(await hasPermissionForAuth(auth, "workspace:manage"))) {
    return NextResponse.json({ error: "Sizda bu amalni bajarish huquqi yo'q." }, { status: 403 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  const parsed = createSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0].message, issues: parsed.error.flatten() }, { status: 400 })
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
