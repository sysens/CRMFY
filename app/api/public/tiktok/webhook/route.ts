import crypto from "crypto"

import { PrismaClientKnownRequestError } from "@prisma/client/runtime/client"
import { NextRequest, NextResponse } from "next/server"

import { prisma } from "@/lib/server/db"
import { isAllowedLoadTestWorkspace, isAuthorizedLoadTestRequest } from "@/lib/server/load-test-auth"
import { logger } from "@/lib/server/logger"
import { processTikTokWebhook } from "@/lib/server/tiktok-client"
import { verifyTikTokSignature } from "@/lib/server/webhook-verification"
import { resolveConnectedAccountResolution } from "@/lib/server/channel-account-resolution"
import { protectWebhookRequest, readWebhookBodyWithLimit } from "@/lib/server/webhook-security"
import { Provider } from "@/lib/shared/prisma-enums"

function isDuplicateError(error: unknown) {
  return error instanceof PrismaClientKnownRequestError && error.code === "P2002"
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function parseJsonRecord(text: string): Record<string, unknown> | null {
  try {
    return asRecord(JSON.parse(text))
  } catch {
    return null
  }
}

function pickString(source: Record<string, unknown> | null, ...keys: string[]): string | null {
  if (!source) return null
  for (const key of keys) {
    const value = source[key]
    if (typeof value === "string" && value.trim().length > 0) {
      return value.trim()
    }
  }
  return null
}

function pickRecord(source: Record<string, unknown> | null, ...keys: string[]): Record<string, unknown> | null {
  if (!source) return null
  for (const key of keys) {
    const value = asRecord(source[key])
    if (value) return value
  }
  return null
}

function addCandidate(candidates: Set<string>, value: string | null | undefined) {
  if (value && value.trim().length > 0) {
    candidates.add(value.trim())
  }
}

function addParticipantCandidates(
  candidates: Set<string>,
  participants: unknown,
  role?: "BUSINESS_ACCOUNT" | "PERSONAL_ACCOUNT"
) {
  if (!Array.isArray(participants)) return
  for (const participant of participants) {
    const record = asRecord(participant)
    if (role && pickString(record, "role") !== role) continue
    addCandidate(candidates, pickString(record, "id", "open_id", "unique_identifier"))
  }
}

interface TikTokAccountCandidates {
  primary: string[]
  fallback: string[]
}

function collectTikTokAccountCandidates(payload: Record<string, unknown>): TikTokAccountCandidates {
  const primary = new Set<string>()
  const fallback = new Set<string>()
  const data = asRecord(payload.data)
  const message = pickRecord(data, "message", "message_data") || pickRecord(payload, "message", "message_data")
  const sender = pickRecord(data, "sender", "from_user") || pickRecord(message, "sender", "from_user")
  const recipient = pickRecord(data, "recipient", "to_user") || pickRecord(message, "recipient", "to_user")

  for (const source of [payload, data, message, sender, recipient]) {
    addCandidate(primary, pickString(source, "business_id", "businessId"))
    addCandidate(fallback, pickString(source, "open_id", "user_openid"))
    addCandidate(fallback, pickString(source, "sender_open_id", "recipient_open_id"))
    addCandidate(fallback, pickString(source, "from_open_id", "to_open_id"))
    addCandidate(fallback, pickString(source, "id", "unique_identifier"))
  }

  addParticipantCandidates(primary, payload.participants, "BUSINESS_ACCOUNT")
  addParticipantCandidates(primary, data?.participants, "BUSINESS_ACCOUNT")
  addParticipantCandidates(primary, message?.participants, "BUSINESS_ACCOUNT")
  addParticipantCandidates(fallback, payload.participants)
  addParticipantCandidates(fallback, data?.participants)
  addParticipantCandidates(fallback, message?.participants)

  return {
    primary: Array.from(primary),
    fallback: Array.from(fallback).filter((candidate) => !primary.has(candidate)),
  }
}

function buildExternalEventId(payload: Record<string, unknown>, rawBody: string): string {
  const data = asRecord(payload.data)
  const message = pickRecord(data, "message", "message_data") || pickRecord(payload, "message", "message_data")
  const messageId =
    pickString(payload, "message_id", "messageId", "id") ??
    pickString(data, "message_id", "messageId", "id") ??
    pickString(message, "message_id", "messageId", "id")
  if (messageId) {
    return messageId
  }

  const eventName = pickString(payload, "event", "event_type") ?? "event"
  const sender =
    pickString(data, "sender_open_id", "user_openid", "open_id") ??
    pickString(payload, "sender_open_id", "user_openid", "open_id")
  const recipient =
    pickString(data, "recipient_open_id", "open_id") ??
    pickString(payload, "recipient_open_id", "open_id")
  const createTime =
    pickString(data, "create_time") ??
    pickString(payload, "create_time") ??
    pickString(message, "create_time", "timestamp") ??
    String(Date.now())

  const composite = [eventName, sender ?? "unknown", recipient ?? "unknown", createTime].join(":")
  const digest = crypto.createHash("sha256").update(rawBody).digest("hex").slice(0, 16)
  return `${composite}:${digest}`
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url)
  const challenge = searchParams.get("challenge")
  logger.info(
    { hasChallenge: Boolean(challenge) },
    "[tiktok webhook] GET verification request received"
  )

  if (challenge) {
    return new NextResponse(challenge)
  }

  return NextResponse.json({ ok: true })
}

export async function POST(req: NextRequest) {
  try {
    const protectionResponse = await protectWebhookRequest(req, {
      provider: "tiktok",
      maxBodyBytes: 128 * 1024,
      maxRequests: 120,
      windowSeconds: 60,
    })
    if (protectionResponse) {
      return protectionResponse
    }

    // Enforce the size cap on the actual bytes (Content-Length may be absent or wrong).
    const bodyResult = await readWebhookBodyWithLimit(req, 128 * 1024)
    if (!bodyResult.ok) {
      return bodyResult.response
    }
    const rawBody = bodyResult.text
    const signature =
      req.headers.get("tiktok-signature") ||
      req.headers.get("x-tiktok-signature") ||
      req.headers.get("x-tt-signature") ||
      ""

    logger.info(
      {
        bodySize: rawBody.length,
        hasSignature: Boolean(signature),
      },
      "[tiktok webhook] POST request received"
    )

    const payload = parseJsonRecord(rawBody)
    if (!payload) {
      return NextResponse.json({ error: "Invalid JSON" }, { status: 400 })
    }
    const data = asRecord(payload.data)
    const eventName =
      pickString(payload, "event", "event_type") ??
      pickString(data, "event", "event_type") ??
      ""
    const eventNameLower = eventName.toLowerCase()
    const challenge =
      pickString(payload, "challenge") ??
      pickString(data, "challenge")

    const clientSecret = process.env.TIKTOK_BUSINESS_APP_SECRET || process.env.TIKTOK_CLIENT_SECRET
    if (!clientSecret) {
      logger.error("[tiktok webhook] TikTok webhook secret is not configured")
      return NextResponse.json({ error: "Webhook not configured" }, { status: 503 })
    }

    const senderForChallenge =
      pickString(data, "sender_open_id", "user_openid", "open_id") ??
      pickString(payload, "sender_open_id", "user_openid", "open_id")
    const recipientForChallenge =
      pickString(data, "recipient_open_id", "open_id") ??
      pickString(payload, "recipient_open_id", "open_id")
    const isPureChallenge = Boolean(challenge) && !senderForChallenge && !recipientForChallenge

    if (!signature && !isPureChallenge) {
      logger.warn("[tiktok webhook] missing signature for non-challenge request")
      return NextResponse.json({ error: "Invalid signature" }, { status: 401 })
    }

    if (signature && !verifyTikTokSignature(rawBody, signature, clientSecret)) {
      logger.warn(
        { hasSignature: Boolean(signature) },
        "[tiktok webhook] invalid signature"
      )
      return NextResponse.json({ error: "Invalid signature" }, { status: 401 })
    }

    if (challenge) {
      return new NextResponse(challenge)
    }

    if (
      eventNameLower === "tiktok.ping" ||
      eventNameLower.includes("ping") ||
      eventNameLower.includes("verify") ||
      eventNameLower.includes("challenge")
    ) {
      return NextResponse.json({ ok: true })
    }

    const candidateGroups = collectTikTokAccountCandidates(payload)
    const firstCandidateIds = candidateGroups.primary.length > 0 ? candidateGroups.primary : candidateGroups.fallback

    if (firstCandidateIds.length === 0) {
      logger.warn("[tiktok webhook] no openId candidates found in payload")
      return NextResponse.json({ error: "No openId found" }, { status: 400 })
    }

    let matchedCandidateIds = firstCandidateIds
    let resolution = await resolveConnectedAccountResolution({
      provider: Provider.tiktok,
      externalIds: matchedCandidateIds,
    })
    if (!resolution.account && candidateGroups.primary.length > 0 && candidateGroups.fallback.length > 0) {
      const fallbackResolution = await resolveConnectedAccountResolution({
        provider: Provider.tiktok,
        externalIds: candidateGroups.fallback,
      })
      if (fallbackResolution.account || fallbackResolution.matchCount > 0) {
        matchedCandidateIds = candidateGroups.fallback
        resolution = fallbackResolution
      }
    }

    let channelAccount = resolution.account
    if (!channelAccount && resolution.duplicateInWorkspace) {
      channelAccount = await prisma.channelAccount.findFirst({
        where: {
          provider: Provider.tiktok,
          status: { in: ["connected", "active"] },
          externalId: { in: matchedCandidateIds },
        },
        orderBy: { createdAt: "desc" },
      })
    }

    if (!channelAccount) {
      const count = await prisma.channelAccount.count({
        where: {
          provider: Provider.tiktok,
          status: { in: ["connected", "active"] },
          externalId: { in: [...candidateGroups.primary, ...candidateGroups.fallback] },
        },
      })
      logger.warn(
        {
          candidateIds: matchedCandidateIds,
          fallbackCandidateIds: candidateGroups.fallback,
          count,
          matchedWorkspaces: resolution.workspaceCount,
        },
        "[tiktok webhook] no resolvable connected channel account for openId candidates"
      )
      return NextResponse.json({ error: "Channel not found" }, { status: 404 })
    }

    if (isAuthorizedLoadTestRequest(req.headers) && !isAllowedLoadTestWorkspace(channelAccount.workspaceId, req.headers)) {
      logger.warn(
        { workspaceId: channelAccount.workspaceId },
        "[tiktok webhook] load-test workspace is not allowed"
      )
      return NextResponse.json({ error: "Channel not found" }, { status: 404 })
    }

    if (resolution.duplicateInWorkspace) {
      logger.warn(
        {
          candidateIds: matchedCandidateIds,
          workspaceId: channelAccount.workspaceId,
          duplicateCount: resolution.matchCount,
        },
        "[tiktok webhook] duplicate active channel accounts detected; using newest match"
      )
    }

    const externalEventId = buildExternalEventId(payload, rawBody)

    let idempotencyId: string | null = null
    try {
      const idempotent = await prisma.webhookIdempotency.create({
        data: {
          workspaceId: channelAccount.workspaceId,
          provider: Provider.tiktok,
          externalEventId,
        },
        select: { id: true },
      })
      idempotencyId = idempotent.id
    } catch (error) {
      if (isDuplicateError(error)) {
        logger.info({ externalEventId }, "[tiktok webhook] duplicate event ignored")
        return NextResponse.json({ ok: true, deduped: true })
      }
      throw error
    }

    try {
      await processTikTokWebhook(
        channelAccount.workspaceId,
        channelAccount.id,
        payload,
        channelAccount.externalId || undefined
      )
    } catch (error) {
      if (idempotencyId) {
        await prisma.webhookIdempotency.delete({ where: { id: idempotencyId } }).catch(() => {})
      }
      throw error
    }

    return NextResponse.json({ ok: true })
  } catch (error) {
    logger.error({ err: error }, "[tiktok webhook error]")
    return NextResponse.json({ error: "Internal Error" }, { status: 500 })
  }
}
