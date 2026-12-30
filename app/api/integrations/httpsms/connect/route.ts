import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { getWorkspacePhoneCountry, normalizePhone } from "@/lib/server/contacts"
import { validateCsrfToken } from "@/lib/server/csrf"
import { encryptSecret } from "@/lib/server/crypto"
import { prisma } from "@/lib/server/db"
import { checkHttpsmsAccount } from "@/lib/server/httpsms-client"
import { logger } from "@/lib/server/logger"
import { hasIntegrationSettingsAccessForAuth } from "@/lib/server/permissions"
import { isValidPhoneInput, phoneLookupCandidates } from "@/lib/shared/phone"
import { Provider } from "@/lib/shared/prisma-enums"
import { Role } from "@/lib/shared/workspace-role"

const INVALID_PHONE = "Telefon raqam noto'g'ri. Masalan: +998901234567"
const INVALID_API_KEY = "httpSMS API Key to'liq kiritilmagan"

const connectSchema = z.object({
  phoneNumber: z.string({ error: INVALID_PHONE }).trim().min(4, INVALID_PHONE).max(32, INVALID_PHONE),
  apiKey: z.string({ error: INVALID_API_KEY }).trim().min(10, INVALID_API_KEY),
  name: z.string().trim().min(1).max(100).optional(),
})

const resolveConnectError = (error: unknown) => {
  if (error instanceof Error && error.message.includes("invalid input value for enum") && error.message.includes("Provider")) {
    return "httpsms provider hali DBga qo'shilmagan. Migratsiyani ishga tushiring."
  }
  // Ichki xato matni mijozga qaytarilmaydi — server logida.
  logger.error({ err: error }, "[httpsms] connect failed")
  return "Ulanishda xatolik"
}

export async function POST(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership || !(await hasIntegrationSettingsAccessForAuth(auth, "edit"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }
  if (auth.membership.role !== Role.admin && !auth.user.isAdmin) {
    return NextResponse.json({ error: "Only admins can connect SMS" }, { status: 403 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })

  const body = await req.json().catch(() => ({}))
  const parsed = connectSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0].message, issues: parsed.error.flatten() },
      { status: 400 }
    )
  }

  try {
    const { apiKey, name } = parsed.data
    const workspaceId = auth.workspace.id
    const defaultCountry = await getWorkspacePhoneCountry(workspaceId)
    const phoneNumber = normalizePhone(parsed.data.phoneNumber, defaultCountry)
    if (!phoneNumber || !isValidPhoneInput(parsed.data.phoneNumber, { defaultCountry })) {
      return NextResponse.json({ error: INVALID_PHONE }, { status: 400 })
    }

    const problem = await checkHttpsmsAccount({ apiKey, phoneNumber })
    if (problem) return NextResponse.json({ error: problem }, { status: 400 })

    const accessTokenEncrypted = encryptSecret(apiKey)
    const credentials = { phoneNumber }

    // Raqam ilgari boshqa ko'rinishda ("901234567") saqlangan bo'lsa ham o'sha qator davom etadi.
    const matches = await prisma.channelAccount.findMany({
      where: {
        workspaceId,
        provider: Provider.httpsms,
        externalId: {
          in: [parsed.data.phoneNumber, ...phoneLookupCandidates(parsed.data.phoneNumber, { defaultCountry })],
        },
      },
    })
    const existing = matches.find((match) => match.externalId === phoneNumber) ?? matches[0]

    const account = existing
      ? await prisma.channelAccount.update({
          where: { id: existing.id },
          data: {
            name: name ?? existing.name ?? `SMS ${phoneNumber}`,
            externalId: phoneNumber,
            accessTokenEncrypted,
            status: "active",
            // Reconnecting reuses a soft-disconnected row (SMS history is kept).
            disconnectedAt: null,
            credentials,
          },
        })
      : await prisma.channelAccount.create({
          data: {
            workspaceId,
            userId: auth.user.id,
            provider: Provider.httpsms,
            name: name ?? `SMS ${phoneNumber}`,
            externalId: phoneNumber,
            accessTokenEncrypted,
            status: "active",
            credentials,
          },
        })

    return NextResponse.json({
      account: {
        id: account.id,
        name: account.name,
        phoneNumber,
        status: account.status,
      },
    })
  } catch (error) {
    return NextResponse.json({ error: resolveConnectError(error) }, { status: 500 })
  }
}
