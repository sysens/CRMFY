import crypto from "crypto"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { resolveAppUrl } from "@/lib/server/app-url"
import { createResetToken } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { prisma } from "@/lib/server/db"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { sendEmail } from "@/lib/server/email"
import { logger } from "@/lib/server/logger"
import { checkRateLimit, getIP, getRateLimitHeaders, resolveRateLimitOnError } from "@/lib/server/rate-limit"

const requestSchema = z.object({
  email: z.string().trim().email().max(254),
})

const IP_WINDOW_MS = 15 * 60 * 1000
const IP_MAX_REQUESTS = 5
const EMAIL_WINDOW_MS = 60 * 60 * 1000
const EMAIL_MAX_REQUESTS = 3
const MIN_RESPONSE_MS = 450
const MAX_JITTER_MS = 250
const GENERIC_RESPONSE = {
  ok: true,
  message: "Agar email tizimda mavjud bo'lsa, parolni tiklash bo'yicha ko'rsatma yuborildi.",
} as const

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function normalizeEmail(value: string): string {
  return value.trim().toLowerCase()
}

function hashEmailForRateLimit(email: string): string {
  const secret = process.env.SESSION_SECRET || "forgot-password-rate-limit"
  return crypto.createHash("sha256").update(`${email}:${secret}`).digest("hex")
}

function isLoopbackIp(ip: string): boolean {
  return ip === "127.0.0.1" || ip === "::1" || ip === "::ffff:127.0.0.1"
}

function shouldReturnDevToken(req: NextRequest, ip: string): boolean {
  if (process.env.NODE_ENV !== "development") return false
  if (process.env.DEV_RETURN_RESET_TOKEN !== "true") return false
  if (!isLoopbackIp(ip)) return false

  const host = req.headers.get("host")?.toLowerCase().trim() || ""
  return host.startsWith("localhost") || host.startsWith("127.0.0.1")
}

async function enforceResponseFloor(startedAt: number): Promise<void> {
  const minDuration = MIN_RESPONSE_MS + Math.floor(Math.random() * MAX_JITTER_MS)
  const elapsed = Date.now() - startedAt
  if (elapsed < minDuration) {
    await sleep(minDuration - elapsed)
  }
}

async function sendPasswordResetEmail(email: string, token: string, req: NextRequest): Promise<void> {
  const appUrl = resolveAppUrl(req)
  const resetLink = `${appUrl}/reset-password?token=${encodeURIComponent(token)}`

  const result = await sendEmail({
    to: email,
    subject: "Parolni tiklash",
    html: `
      <div style="font-family: sans-serif; max-width: 640px; margin: 0 auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 12px;">
        <h2 style="margin: 0 0 12px; color: #111827;">Parolni tiklash</h2>
        <p style="color: #374151; line-height: 1.6;">
          Hisobingiz uchun parolni tiklash so'rovi qabul qilindi.
          Quyidagi tugma orqali yangi parol o'rnating:
        </p>
        <div style="margin: 28px 0; text-align: center;">
          <a href="${resetLink}" style="background: #2563eb; color: #ffffff; text-decoration: none; padding: 12px 22px; border-radius: 8px; display: inline-block; font-weight: 600;">
            Parolni yangilash
          </a>
        </div>
        <p style="color: #6b7280; line-height: 1.6; margin: 0;">
          Havola 60 daqiqa davomida amal qiladi. Agar bu so'rovni siz yubormagan bo'lsangiz, ushbu xatni e'tiborsiz qoldiring.
        </p>
      </div>
    `,
  })

  if (!result.success) {
    logger.error({ reason: result.error }, "Password reset email was not sent")
  }
}

export async function POST(req: NextRequest) {
  const startedAt = Date.now()

  try {
    const csrf = await validateCsrfToken(req)
    if (!csrf.valid) {
      return NextResponse.json({ error: "CSRF token noto'g'ri. Sahifani yangilab, qayta urinib ko'ring." }, { status: 403 })
    }

    const parsed = requestSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: "Email noto'g'ri kiritildi", issues: parsed.error.flatten() }, { status: 400 })
    }

    const email = normalizeEmail(parsed.data.email)
    const ip = getIP(req)

    const ipLimiter = await checkRateLimit(`forgot:ip:${ip}`, {
      windowMs: IP_WINDOW_MS,
      maxRequests: IP_MAX_REQUESTS,
      keyPrefix: "ratelimit:auth:forgot:ip",
      onError: resolveRateLimitOnError("deny"),
    })
    const headers = getRateLimitHeaders(ipLimiter)

    if (!ipLimiter.allowed) {
      return NextResponse.json(
        { error: `Juda ko'p urinish. ${ipLimiter.retryAfter || 60} soniyadan keyin qayta urinib ko'ring.` },
        { status: 429, headers }
      )
    }

    const emailLimiter = await checkRateLimit(`forgot:email:${hashEmailForRateLimit(email)}`, {
      windowMs: EMAIL_WINDOW_MS,
      maxRequests: EMAIL_MAX_REQUESTS,
      keyPrefix: "ratelimit:auth:forgot:email",
      onError: resolveRateLimitOnError("deny"),
    })

    let resetToken: string | null = null

    if (emailLimiter.allowed) {
      const user = await prisma.user.findUnique({
        where: { email },
        select: { id: true, email: true },
      })

      if (user) {
        const { token, tokenHash, expiresAt } = createResetToken(60)

        await prisma.$transaction(async (tx: TransactionClient) => {
          await tx.passwordResetToken.updateMany({
            where: {
              userId: user.id,
              usedAt: null,
            },
            data: {
              usedAt: new Date(),
            },
          })

          await tx.passwordResetToken.create({
            data: { userId: user.id, tokenHash, expiresAt },
          })
        })

        // Email fon rejimida yuboriladi: SMTP kechikishi javob vaqtiga ta'sir qilmasin
        // (aks holda mavjud/mavjud bo'lmagan email'larni vaqt bo'yicha farqlash mumkin).
        void sendPasswordResetEmail(user.email, token, req).catch((error: unknown) => {
          logger.error({ err: error }, "Password reset email dispatch failed")
        })
        resetToken = token
      }
    }

    if (shouldReturnDevToken(req, ip) && resetToken) {
      const appUrl = resolveAppUrl(req)
      return NextResponse.json(
        {
          ...GENERIC_RESPONSE,
          resetToken,
          resetLink: `${appUrl}/reset-password?token=${encodeURIComponent(resetToken)}`,
        },
        { headers }
      )
    }

    return NextResponse.json(GENERIC_RESPONSE, { headers })
  } finally {
    await enforceResponseFloor(startedAt)
  }
}
