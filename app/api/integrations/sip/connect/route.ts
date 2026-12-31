import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { encryptSecret } from "@/lib/server/crypto"
import { prisma } from "@/lib/server/db"
import { logger } from "@/lib/server/logger"
import { hasIntegrationSettingsAccessForAuth } from "@/lib/server/permissions"
import { SIP_TRUNK_COUNTRIES, type SipTrunkCountry } from "@/lib/server/telephony/sip.types"
import { assertSafeOutboundUrl, checkOutboundUrlFormat } from "@/lib/server/telephony/ssrf-guard"
import { isWorkspaceRootAdmin } from "@/lib/server/workspace-root-admin"
import { isValidPhoneInput, normalizePhoneNumber, phoneLookupCandidates } from "@/lib/shared/phone"
import { Provider } from "@/lib/shared/prisma-enums"

/** Format-level check (http/https, no credentials, no internal hostname / private IP literal). */
function isValidPbxUrl(value: string): boolean {
  return checkOutboundUrlFormat(value).ok
}

const asteriskSchema = z.object({
  pbxType: z.literal("asterisk_ari"),
  name: z.string().trim().min(1).max(100).optional(),
  countryCode: z.enum(SIP_TRUNK_COUNTRIES).default("UZ"),
  phoneNumber: z.string().trim().min(4).max(32),
  ariBaseUrl: z.string().trim().refine(isValidPbxUrl, "ARI base URL noto'g'ri"),
  ariUsername: z.string().trim().min(1).max(100),
  ariPassword: z.string().min(1).max(500),
  ariApplication: z.string().trim().min(1).max(100).default("crmfy"),
  endpointTemplate: z.string().trim().min(4).max(200),
  callerId: z.string().trim().max(80).optional(),
  webhookSecret: z.string().trim().min(16).max(200),
})

const sipuniSchema = z.object({
  pbxType: z.literal("sipuni"),
  name: z.string().trim().min(1).max(100).optional(),
  countryCode: z.enum(SIP_TRUNK_COUNTRIES).default("UZ"),
  phoneNumber: z.string().trim().min(4).max(32),
  sipuniUser: z.string().trim().min(1).max(100),
  sipuniSecret: z.string().trim().min(8).max(500),
  sipnumber: z.string().trim().min(1).max(64),
  sipnumber2: z.string().trim().max(64).optional(),
  callerId: z.string().trim().max(80).optional(),
  webhookSecret: z.string().trim().min(16).max(200),
})

const connectSchema = z.discriminatedUnion("pbxType", [asteriskSchema, sipuniSchema])

/** SipTelephonySettings formasidagi maydon nomlari */
const FIELD_LABELS: Record<string, string> = {
  phoneNumber: "Telefon raqam",
  ariBaseUrl: "ARI base URL",
  ariUsername: "ARI username",
  ariPassword: "ARI password",
  ariApplication: "ARI application",
  endpointTemplate: "Asterisk endpoint template",
  sipuniUser: "Sipuni user ID",
  sipuniSecret: "Sipuni secret",
  sipnumber: "Xodim ichki SIP raqami",
  sipnumber2: "Ikkinchi SIP raqam",
  callerId: "Caller ID override",
  webhookSecret: "Webhook secret",
}

function describeInvalidField(error: z.ZodError): string {
  const issue = error.issues[0]
  const label = FIELD_LABELS[String(issue?.path[0])]
  if (!issue || !label) return "So'rov ma'lumotlari noto'g'ri"
  if (issue.code === "too_small") return `${label}: kamida ${issue.minimum} ta belgi kiriting`
  if (issue.code === "too_big") return `${label}: ${issue.maximum} ta belgidan oshmasin`
  return `${label} noto'g'ri`
}

function isPhoneCompatibleWithCountry(phoneNumber: string, countryCode: SipTrunkCountry): boolean {
  const compact = phoneNumber.replace(/\D/g, "")
  if (countryCode === "UZ") return compact.startsWith("998")
  if (countryCode === "TR") return compact.startsWith("90")
  return false
}

const resolveConnectError = (error: Error) => {
  if (error.message.includes("invalid input value for enum") && error.message.includes("Provider")) {
    return "sip provider hali DBga qo'shilmagan. Migratsiyani ishga tushiring."
  }
  // Ichki xato matni (DB / tarmoq) mijozga qaytarilmaydi — server logida.
  return "Ulanishda xatolik"
}

export async function POST(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership || !(await hasIntegrationSettingsAccessForAuth(auth, "edit"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }
  if (!isWorkspaceRootAdmin(auth)) {
    return NextResponse.json({ error: "Only workspace root admin can connect telephony" }, { status: 403 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })

  const body = await req.json().catch(() => ({}))
  const normalizedBody = body && typeof body === "object" && !(body as { pbxType?: string }).pbxType
    ? { pbxType: "asterisk_ari", ...body }
    : body
  const parsed = connectSchema.safeParse(normalizedBody)
  if (!parsed.success) {
    return NextResponse.json(
      { error: describeInvalidField(parsed.error), issues: parsed.error.flatten() },
      { status: 400 }
    )
  }

  try {
    const defaultCountry = parsed.data.countryCode
    const phoneNumber = normalizePhoneNumber(parsed.data.phoneNumber, { defaultCountry })
    if (!phoneNumber || !isValidPhoneInput(parsed.data.phoneNumber, { defaultCountry })) {
      const example = defaultCountry === "TR" ? "+905321234567" : "+998901234567"
      return NextResponse.json({ error: `Telefon raqam noto'g'ri. Masalan: ${example}` }, { status: 400 })
    }
    const data = { ...parsed.data, phoneNumber }
    if (!isPhoneCompatibleWithCountry(data.phoneNumber, data.countryCode)) {
      return NextResponse.json(
        {
          error:
            data.countryCode === "UZ"
              ? "O'zbekiston SIP raqami +998 bilan boshlanishi kerak."
              : "Turkiya SIP raqami +90 bilan boshlanishi kerak.",
        },
        { status: 400 }
      )
    }

    if (data.pbxType === "asterisk_ari") {
      // SSRF: hostname DNS orqali resolve qilinadi — private/loopback/link-local/ULA/CGNAT/multicast
      // (IPv4 va IPv6, IPv4-mapped ham) manzillar bloklanadi. Har bir originate'da ham qayta tekshiriladi.
      try {
        await assertSafeOutboundUrl(data.ariBaseUrl)
      } catch {
        return NextResponse.json(
          { error: "ARI base URL ichki yoki ruxsat etilmagan manzilga ishora qiladi" },
          { status: 400 }
        )
      }
    }

    const workspaceId = auth.workspace.id
    const { accessTokenEncrypted, credentials, defaultName } = buildAccountPayload(data)

    // Raqam ilgari boshqa ko'rinishda ("998901234567") saqlangan bo'lsa ham o'sha qator davom etadi.
    const matches = await prisma.channelAccount.findMany({
      where: {
        workspaceId,
        provider: Provider.sip,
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
            name: data.name ?? existing.name ?? defaultName,
            externalId: phoneNumber,
            accessTokenEncrypted,
            status: "active",
            // Reconnecting reuses a soft-disconnected row (call history is kept).
            disconnectedAt: null,
            credentials,
          },
        })
      : await prisma.channelAccount.create({
          data: {
            workspaceId,
            userId: auth.user.id,
            provider: Provider.sip,
            name: data.name ?? defaultName,
            externalId: data.phoneNumber,
            accessTokenEncrypted,
            status: "active",
            credentials,
          },
        })

    return NextResponse.json({
      account: {
        id: account.id,
        name: account.name,
        phoneNumber: account.externalId,
        status: account.status,
        pbxType: data.pbxType,
      },
    })
  } catch (error) {
    logger.error({ err: error, workspaceId: auth.workspace.id }, "[sip] connect failed")
    return NextResponse.json(
      { error: resolveConnectError(error instanceof Error ? error : new Error("Ulanishda xatolik")) },
      { status: 500 }
    )
  }
}

function buildAccountPayload(data: z.infer<typeof connectSchema>) {
  if (data.pbxType === "asterisk_ari") {
    return {
      accessTokenEncrypted: encryptSecret(
        JSON.stringify({
          ariUsername: data.ariUsername,
          ariPassword: data.ariPassword,
          webhookSecret: data.webhookSecret,
        })
      ),
      credentials: {
        pbxType: "asterisk_ari" as const,
        countryCode: data.countryCode,
        phoneNumber: data.phoneNumber,
        ariBaseUrl: data.ariBaseUrl.replace(/\/+$/, ""),
        ariApplication: data.ariApplication,
        endpointTemplate: data.endpointTemplate,
        callerId: data.callerId || null,
      },
      defaultName: `SIP ${data.phoneNumber}`,
    }
  }

  return {
    accessTokenEncrypted: encryptSecret(
      JSON.stringify({
        sipuniSecret: data.sipuniSecret,
        webhookSecret: data.webhookSecret,
      })
    ),
    credentials: {
      pbxType: "sipuni" as const,
      countryCode: data.countryCode,
      phoneNumber: data.phoneNumber,
      sipuniUser: data.sipuniUser,
      sipnumber: data.sipnumber,
      sipnumber2: data.sipnumber2 || null,
      callerId: data.callerId || null,
    },
    defaultName: `Sipuni ${data.phoneNumber}`,
  }
}
