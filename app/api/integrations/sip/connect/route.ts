import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { encryptSecret } from "@/lib/server/crypto"
import { prisma } from "@/lib/server/db"
import { hasIntegrationSettingsAccessForAuth } from "@/lib/server/permissions"
import { SIP_TRUNK_COUNTRIES, type SipTrunkCountry } from "@/lib/server/telephony/sip.types"
import { isWorkspaceRootAdmin } from "@/lib/server/workspace-root-admin"
import { Provider } from "@/lib/shared/prisma-enums"

function isValidPbxUrl(value: string): boolean {
  try {
    const url = new URL(value)
    if (url.protocol !== "https:" && url.protocol !== "http:") return false
    const hostname = url.hostname.toLowerCase()
    return hostname !== "169.254.169.254" && !hostname.endsWith(".metadata.google.internal")
  } catch {
    return false
  }
}

const connectSchema = z.object({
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
  return error.message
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
  const parsed = connectSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  try {
    const data = parsed.data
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

    const workspaceId = auth.workspace.id
    const accessTokenEncrypted = encryptSecret(JSON.stringify({
      ariUsername: data.ariUsername,
      ariPassword: data.ariPassword,
      webhookSecret: data.webhookSecret,
    }))
    const credentials = {
      pbxType: "asterisk_ari",
      countryCode: data.countryCode,
      phoneNumber: data.phoneNumber,
      ariBaseUrl: data.ariBaseUrl.replace(/\/+$/, ""),
      ariApplication: data.ariApplication,
      endpointTemplate: data.endpointTemplate,
      callerId: data.callerId || null,
    }

    const existing = await prisma.channelAccount.findFirst({
      where: {
        workspaceId,
        provider: Provider.sip,
        externalId: data.phoneNumber,
      },
    })

    const account = existing
      ? await prisma.channelAccount.update({
          where: { id: existing.id },
          data: {
            name: data.name ?? existing.name ?? `SIP ${data.phoneNumber}`,
            accessTokenEncrypted,
            status: "active",
            credentials,
          },
        })
      : await prisma.channelAccount.create({
          data: {
            workspaceId,
            userId: auth.user.id,
            provider: Provider.sip,
            name: data.name ?? `SIP ${data.phoneNumber}`,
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
        pbxType: "asterisk_ari",
      },
    })
  } catch (error) {
    return NextResponse.json(
      { error: resolveConnectError(error instanceof Error ? error : new Error("Ulanishda xatolik")) },
      { status: 500 }
    )
  }
}
