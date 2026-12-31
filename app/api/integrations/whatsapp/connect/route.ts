import { Provider } from "@/lib/shared/prisma-enums"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { getWorkspacePhoneCountry, normalizePhone } from "@/lib/server/contacts"
import { encryptSecret } from "@/lib/server/crypto"
import { validateCsrfToken } from "@/lib/server/csrf"
import { prisma } from "@/lib/server/db"
import { logger } from "@/lib/server/logger"
import { notifyIntegrationActivity } from "@/lib/server/monitoring/activity-alerts"
import { hasIntegrationSettingsAccessForAuth } from "@/lib/server/permissions"
import {
  canAccessWhatsAppCloudNumber,
  findWhatsAppCloudAccountForWorkspace,
  getWhatsAppCloudPhoneNumberId,
} from "@/lib/server/whatsapp-accounts"
import { isValidPhoneInput } from "@/lib/shared/phone"

const connectSchema = z
  .object({
    phoneNumber: z.string().min(5, "WhatsApp raqamini kiriting"),
    name: z.string().trim().min(1).max(100).optional(),
    /** Per-account WhatsApp Cloud API credentials (preferred over the global env config). */
    phoneNumberId: z.string().trim().regex(/^\d{5,32}$/, "Phone number ID noto'g'ri").optional(),
    accessToken: z.string().trim().min(20).max(4096).optional(),
  })
  .refine((value) => Boolean(value.phoneNumberId) === Boolean(value.accessToken), {
    message: "phoneNumberId va accessToken birga yuborilishi kerak",
    path: ["accessToken"],
  })

export async function POST(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership || !(await hasIntegrationSettingsAccessForAuth(auth, "edit"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  const body = await req.json().catch(() => null)
  const parsed = connectSchema.safeParse(body)

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const workspaceId = auth.workspace.id
  const { name, accessToken } = parsed.data
  const defaultCountry = await getWorkspacePhoneCountry(workspaceId)
  const phoneNumber = normalizePhone(parsed.data.phoneNumber, defaultCountry)
  if (!phoneNumber || !isValidPhoneInput(parsed.data.phoneNumber, { defaultCountry })) {
    return NextResponse.json({ error: "Telefon raqam noto'g'ri. Masalan: +998901234567" }, { status: 400 })
  }

  // Per-account credentials take precedence; the global env config is a legacy fallback. Its single
  // number belongs to the platform, so only a platform admin may attach it to a workspace.
  const envPhoneNumberId = auth.user.isAdmin ? process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() : undefined
  const phoneNumberId = parsed.data.phoneNumberId ?? envPhoneNumberId
  const accessTokenEncrypted = accessToken
    ? encryptSecret(accessToken)
    : process.env.WHATSAPP_ACCESS_TOKEN?.trim()
      ? "ENV_CONFIGURED"
      : null

  if (!phoneNumberId || !accessTokenEncrypted) {
    return NextResponse.json({
      error: "WhatsApp Cloud API phone number ID va access token kiriting",
    }, { status: 400 })
  }

  // One Cloud API phone number must belong to exactly one workspace, otherwise inbound
  // webhooks cannot be routed (and would leak across tenants).
  const otherWorkspaceAccounts = await prisma.channelAccount.findMany({
    where: {
      provider: Provider.whatsapp,
      workspaceId: { not: workspaceId },
      status: { not: "disconnected" },
      whatsappSession: { is: null },
    },
    select: { externalId: true, credentials: true },
  })
  const numberTakenElsewhere = otherWorkspaceAccounts.some(
    (row) => row.externalId === phoneNumberId || getWhatsAppCloudPhoneNumberId(row.credentials) === phoneNumberId
  )
  if (numberTakenElsewhere) {
    return NextResponse.json(
      { error: "Bu WhatsApp raqami boshqa workspace'ga ulangan" },
      { status: 409 }
    )
  }

  // Inbound messages are routed by this id, so the number must belong to whoever connects it.
  if (accessToken) {
    try {
      if (!(await canAccessWhatsAppCloudNumber(phoneNumberId, accessToken))) {
        return NextResponse.json(
          { error: "Access token bu raqamga mos kelmadi. Phone number ID va tokenni tekshiring" },
          { status: 400 }
        )
      }
    } catch (error) {
      logger.warn({ err: error, workspaceId }, "[whatsapp] could not verify the Cloud API number")
      return NextResponse.json(
        { error: "WhatsApp serveri javob bermadi. Birozdan keyin qayta urinib ko'ring" },
        { status: 502 }
      )
    }
  }

  // Reuses the existing (possibly soft-disconnected) Cloud API row so history is kept.
  const existing = await findWhatsAppCloudAccountForWorkspace(workspaceId)

  const account = existing
    ? await prisma.channelAccount.update({
        where: { id: existing.id },
        data: {
          name: name?.trim() || existing.name || "WhatsApp",
          externalId: phoneNumberId,
          accessTokenEncrypted,
          status: "connected",
          disconnectedAt: null,
          credentials: {
            integrationType: "cloud_api",
            phoneNumber,
            phoneNumberId,
          },
        },
      })
    : await prisma.channelAccount.create({
        data: {
          workspaceId,
          provider: Provider.whatsapp,
          name: name?.trim() || "WhatsApp",
          externalId: phoneNumberId,
          accessTokenEncrypted,
          status: "connected",
          credentials: {
            integrationType: "cloud_api",
            phoneNumber,
            phoneNumberId,
          },
        },
      })

  void notifyIntegrationActivity({
    event: "connected",
    provider: "whatsapp",
    channelAccountId: account.id,
    workspaceId,
    actorUserId: auth.user.id,
    status: account.status,
    reason: "whatsapp_cloud_connected",
  }).catch((error: unknown) => {
    logger.warn({ err: error, channelAccountId: account.id }, "[monitoring-bot] failed to report WhatsApp cloud connect")
  })

  return NextResponse.json({
    success: true,
    account: {
      id: account.id,
      name: account.name,
      phoneNumber,
      status: account.status,
      createdAt: account.createdAt,
    },
  })
}
