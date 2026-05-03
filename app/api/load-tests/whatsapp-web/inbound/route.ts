import { timingSafeEqual } from "node:crypto"

import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { prisma } from "@/lib/server/db"
import { logger } from "@/lib/server/logger"
import { Provider } from "@/lib/shared/prisma-enums"

const inboundSchema = z.object({
  channelAccountId: z.string().min(1),
  senderJid: z.string().min(5),
  senderName: z.string().trim().min(1).nullable().optional(),
  text: z.string().trim().min(1),
  externalMessageId: z.string().trim().min(1),
  messageAt: z.string().datetime().optional(),
  avatarUrl: z.string().url().nullable().optional(),
})

function secureCompare(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  return timingSafeEqual(Buffer.from(a), Buffer.from(b))
}

function isLoadTestEnabled(req: NextRequest): boolean {
  if (process.env.LOAD_TEST_ENABLED !== "true") return false
  const expectedSecret = process.env.LOAD_TEST_SECRET
  const providedSecret = req.headers.get("x-load-test-secret") ?? ""
  if (!expectedSecret || !providedSecret) return false
  return secureCompare(providedSecret, expectedSecret)
}

export async function POST(req: NextRequest) {
  if (!isLoadTestEnabled(req)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }

  const rawBody = await req.json().catch(() => null)
  const parsed = inboundSchema.safeParse(rawBody)
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const account = await prisma.channelAccount.findUnique({
    where: { id: parsed.data.channelAccountId },
    select: {
      id: true,
      workspaceId: true,
      provider: true,
    },
  })

  if (!account || account.provider !== Provider.whatsapp) {
    return NextResponse.json({ error: "WhatsApp channel account not found" }, { status: 404 })
  }

  const serviceUrl = process.env.WHATSAPP_SERVICE_URL
  const internalSecret = process.env.INTERNAL_SECRET
  if (!serviceUrl || !internalSecret) {
    return NextResponse.json({ error: "WhatsApp service is not configured" }, { status: 503 })
  }

  const response = await fetch(`${serviceUrl}/api/whatsapp/load-test/inbound`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-internal-secret": internalSecret,
    },
    body: JSON.stringify({
      ...parsed.data,
      workspaceId: account.workspaceId,
      channelAccountId: account.id,
    }),
    signal: AbortSignal.timeout(15_000),
  }).catch((error: Error) => {
    logger.error({ err: error, channelAccountId: account.id }, "[whatsapp-load-test] service request failed")
    return null
  })

  if (!response) {
    return NextResponse.json({ error: "WhatsApp service request failed" }, { status: 502 })
  }

  const responseBody = await response.json().catch(() => ({}))
  return NextResponse.json(responseBody, { status: response.status })
}
