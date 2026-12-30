import { NextRequest, NextResponse } from "next/server"

import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { prisma } from "@/lib/server/db"
import { hasIntegrationSettingsAccessForAuth } from "@/lib/server/permissions"
import { isWorkspaceRootAdmin } from "@/lib/server/workspace-root-admin"
import { Provider } from "@/lib/shared/prisma-enums"
import { softDisconnectChannelAccount } from "../../_lib/channel-account-lifecycle"

type SipCredentials = {
  pbxType?: string
  countryCode?: string
  phoneNumber?: string
  ariBaseUrl?: string
  ariApplication?: string
  endpointTemplate?: string
  callerId?: string | null
  sipuniUser?: string
  sipnumber?: string
  sipnumber2?: string | null
}

const resolveStatusError = (error: Error) => {
  if (error.message.includes("invalid input value for enum") && error.message.includes("Provider")) {
    return "sip provider hali DBga qo'shilmagan. Migratsiyani ishga tushiring."
  }
  return error.message
}

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Sessiya muddati tugadi, qayta kiring" }, { status: 401 })
  if (!auth.membership || !(await hasIntegrationSettingsAccessForAuth(auth, "view"))) {
    return NextResponse.json({ error: "Sizda bu amalni bajarish huquqi yo'q." }, { status: 403 })
  }
  if (!isWorkspaceRootAdmin(auth)) {
    return NextResponse.json({ error: "Telefoniya sozlamalarini faqat bosh administrator ko'ra oladi." }, { status: 403 })
  }

  try {
    const accounts = await prisma.channelAccount.findMany({
      // Uzilgan raqam qatori faqat qo'ng'iroqlar tarixi uchun saqlanadi.
      where: { workspaceId: auth.workspace.id, provider: Provider.sip, status: { not: "disconnected" } },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        name: true,
        externalId: true,
        status: true,
        credentials: true,
        createdAt: true,
      },
    })

    return NextResponse.json({
      accounts: accounts.map((account) => {
        const credentials = (account.credentials ?? {}) as SipCredentials
        const pbxType = credentials.pbxType === "sipuni" ? "sipuni" : "asterisk_ari"
        return {
          id: account.id,
          name: account.name,
          phoneNumber: account.externalId,
          status: account.status,
          pbxType,
          countryCode: credentials.countryCode ?? null,
          ariBaseUrl: credentials.ariBaseUrl ?? null,
          ariApplication: credentials.ariApplication ?? null,
          endpointTemplate: credentials.endpointTemplate ?? null,
          sipuniUser: credentials.sipuniUser ?? null,
          sipnumber: credentials.sipnumber ?? null,
          sipnumber2: credentials.sipnumber2 ?? null,
          callerId: credentials.callerId ?? null,
          createdAt: account.createdAt,
        }
      }),
    })
  } catch (error) {
    return NextResponse.json(
      { error: resolveStatusError(error instanceof Error ? error : new Error("Status yuklashda xatolik")) },
      { status: 500 }
    )
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Sessiya muddati tugadi, qayta kiring" }, { status: 401 })
  if (!auth.membership || !(await hasIntegrationSettingsAccessForAuth(auth, "edit"))) {
    return NextResponse.json({ error: "Sizda bu amalni bajarish huquqi yo'q." }, { status: 403 })
  }
  if (!isWorkspaceRootAdmin(auth)) {
    return NextResponse.json({ error: "Telefoniya sozlamalarini faqat bosh administrator o'zgartira oladi." }, { status: 403 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })

  const url = new URL(req.url)
  const id = url.searchParams.get("id")
  if (!id) {
    return NextResponse.json({ error: "id talab qilinadi" }, { status: 400 })
  }

  const account = await prisma.channelAccount.findFirst({
    where: {
      id,
      workspaceId: auth.workspace.id,
      provider: Provider.sip,
    },
    select: { id: true },
  })
  if (account) {
    // Soft disconnect: call history is kept, PBX credentials / webhook secret are wiped.
    await softDisconnectChannelAccount({ workspaceId: auth.workspace.id, channelAccountId: account.id })
  }

  return NextResponse.json({ success: true })
}
