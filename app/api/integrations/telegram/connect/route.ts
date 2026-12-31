import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { hasIntegrationSettingsAccessForAuth } from "@/lib/server/permissions"
import { logger } from "@/lib/server/logger"
import { notifyIntegrationActivity } from "@/lib/server/monitoring/activity-alerts"

import { handleSendCode } from "@/lib/server/telegram/auth/handlers/send-code"
import { handleVerifyCode } from "@/lib/server/telegram/auth/handlers/verify-code"
import { handleVerify2FA } from "@/lib/server/telegram/auth/handlers/verify-2fa"
import { abandonPendingTelegramLogin } from "@/lib/server/telegram/auth/handlers/utils"
import { findTelegramAccountByIdForUser } from "@/lib/server/telegram-accounts"
import { getPersonalConnectBlockReason } from "../../_lib/personal-connect"

const INVALID_REQUEST = "So'rov ma'lumotlari noto'g'ri"
const INVALID_PHONE = "Telefon raqam noto'g'ri. Masalan: +998901234567"
const INVALID_CODE = "Tasdiqlash kodini to'liq kiriting"
const INVALID_PASSWORD = "Parolni kiriting"

const sendCodeSchema = z.object({
  step: z.literal("send_code"),
  phone: z
    .string({ error: INVALID_PHONE })
    .refine((value) => value.replace(/\D/g, "").length >= 5, INVALID_PHONE),
  name: z.string().trim().min(1).max(100).optional(),
})

const verifyCodeSchema = z.object({
  step: z.literal("verify_code"),
  channelAccountId: z.string(),
  code: z.string({ error: INVALID_CODE }).min(4, INVALID_CODE).max(10, INVALID_CODE),
})

const verify2FASchema = z.object({
  step: z.literal("verify_2fa"),
  channelAccountId: z.string(),
  password: z.string({ error: INVALID_PASSWORD }).min(1, INVALID_PASSWORD),
})

const cancelSchema = z.object({
  step: z.literal("cancel"),
  channelAccountId: z.string(),
})

const connectSchema = z.discriminatedUnion("step", [sendCodeSchema, verifyCodeSchema, verify2FASchema, cancelSchema], {
  error: INVALID_REQUEST,
})

export async function POST(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  // Telegram user accounts are personal (each operator connects their own session).
  if (!auth.membership || !(await hasIntegrationSettingsAccessForAuth(auth, "edit", { personalAccount: true }))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  const body = await req.json().catch(() => null)
  const parsed = connectSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? INVALID_REQUEST, issues: parsed.error.flatten() },
      { status: 400 }
    )
  }

  const workspaceId = auth.workspace.id

  if (parsed.data.step !== "cancel") {
    const blockReason = await getPersonalConnectBlockReason(auth)
    if (blockReason) return NextResponse.json({ error: blockReason }, { status: 403 })
  }

  if (parsed.data.step === "send_code") {
    const result = await handleSendCode({
      phone: parsed.data.phone,
      name: parsed.data.name,
      workspaceId,
      userId: auth.user.id,
      canUseColleagueAccount: await hasIntegrationSettingsAccessForAuth(auth, "edit"),
    })

    if (!result.success) {
      return NextResponse.json(
        { error: result.error, waitSeconds: result.waitSeconds },
        { status: result.status || 400 }
      )
    }

    return NextResponse.json({
      success: true,
      step: result.step,
      channelAccountId: result.channelAccountId,
      message: result.message,
    })
  }

  if (parsed.data.step === "cancel") {
    const account = await findTelegramAccountByIdForUser(workspaceId, auth.user.id, parsed.data.channelAccountId)
    if (!account) {
      return NextResponse.json({ error: "Telegram akkaunt topilmadi" }, { status: 404 })
    }
    await abandonPendingTelegramLogin(account.id)
    return NextResponse.json({ success: true, step: "cancelled" })
  }

  if (parsed.data.step === "verify_code") {
    const channelAccountId = parsed.data.channelAccountId
    const result = await handleVerifyCode({
      workspaceId,
      userId: auth.user.id,
      channelAccountId,
      code: parsed.data.code,
    })

    if (!result.success && result.step !== "need_2fa") {
      return NextResponse.json(
        { error: result.error, waitSeconds: result.waitSeconds, reset: result.reset },
        { status: result.status || 400 }
      )
    }

    if (result.step === "need_2fa") {
      return NextResponse.json({
        success: true,
        step: result.step,
        channelAccountId: result.channelAccountId,
        message: result.message,
      })
    }

    void notifyIntegrationActivity({
      event: "connected",
      provider: "telegram",
      channelAccountId,
      workspaceId,
      actorUserId: auth.user.id,
      status: "active",
      reason: "telegram_oauth_completed",
    }).catch((error: unknown) => {
      logger.warn(
        { err: error, channelAccountId },
        "[monitoring-bot] failed to report telegram connection"
      )
    })

    return NextResponse.json({
      success: true,
      step: result.step,
      user: result.user,
    })
  }

  if (parsed.data.step === "verify_2fa") {
    const channelAccountId = parsed.data.channelAccountId
    const result = await handleVerify2FA({
      workspaceId,
      userId: auth.user.id,
      channelAccountId,
      password: parsed.data.password,
    })

    if (!result.success) {
      return NextResponse.json(
        { error: result.error, waitSeconds: result.waitSeconds, reset: result.reset },
        { status: result.status || 400 }
      )
    }

    void notifyIntegrationActivity({
      event: "connected",
      provider: "telegram",
      channelAccountId,
      workspaceId,
      actorUserId: auth.user.id,
      status: "active",
      reason: "telegram_2fa_completed",
    }).catch((error: unknown) => {
      logger.warn(
        { err: error, channelAccountId },
        "[monitoring-bot] failed to report telegram 2fa connection"
      )
    })

    return NextResponse.json({
      success: true,
      step: result.step,
      user: result.user,
    })
  }

  return NextResponse.json({ error: "Invalid step" }, { status: 400 })
}
