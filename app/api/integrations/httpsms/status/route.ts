import { NextRequest, NextResponse } from "next/server"

import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { prisma } from "@/lib/server/db"
import { hasIntegrationSettingsAccessForAuth } from "@/lib/server/permissions"
import { Provider } from "@/lib/shared/prisma-enums"
import { Role } from "@/lib/shared/workspace-role"
import { softDisconnectChannelAccount } from "../../_lib/channel-account-lifecycle"

type HttpsmsCredentials = {
  encrypted?: boolean
  phoneNumber?: string
}

const resolveStatusError = (error: unknown) => {
  if (error instanceof Error) {
    if (error.message.includes("invalid input value for enum") && error.message.includes("Provider")) {
      return "httpsms provider hali DBga qo'shilmagan. Migratsiyani ishga tushiring."
    }
    return error.message
  }
  return "Status yuklashda xatolik"
}

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership || !(await hasIntegrationSettingsAccessForAuth(auth, "view"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }
  if (auth.membership.role !== Role.admin && !auth.user.isAdmin) {
    return NextResponse.json({ error: "Only admins can view SMS integration" }, { status: 403 })
  }

  try {
    const accounts = await prisma.channelAccount.findMany({
      where: {
        workspaceId: auth.workspace.id,
        provider: Provider.httpsms,
        status: { not: "disconnected" },
      },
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

    const payload = accounts.map((acc) => {
      const creds = (acc.credentials ?? {}) as HttpsmsCredentials
      return {
        id: acc.id,
        name: acc.name,
        phoneNumber: acc.externalId,
        status: acc.status,
        encrypted: Boolean(creds.encrypted),
        createdAt: acc.createdAt,
      }
    })

    return NextResponse.json({ accounts: payload })
  } catch (error) {
    return NextResponse.json({ error: resolveStatusError(error) }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership || !(await hasIntegrationSettingsAccessForAuth(auth, "edit"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }
  if (auth.membership.role !== Role.admin && !auth.user.isAdmin) {
    return NextResponse.json({ error: "Only admins can manage SMS integration" }, { status: 403 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })

  const url = new URL(req.url)
  const id = url.searchParams.get("id")
  const phoneNumber = url.searchParams.get("phoneNumber")

  if (!id && !phoneNumber) {
    return NextResponse.json({ error: "id yoki phoneNumber talab qilinadi" }, { status: 400 })
  }

  const accounts = await prisma.channelAccount.findMany({
    where: {
      workspaceId: auth.workspace.id,
      provider: Provider.httpsms,
      status: { not: "disconnected" },
      ...(id ? { id } : {}),
      ...(phoneNumber ? { externalId: phoneNumber } : {}),
    },
    select: { id: true },
  })

  // Soft disconnect: keep the rows so SMS history survives; API keys are wiped.
  for (const account of accounts) {
    await softDisconnectChannelAccount({ workspaceId: auth.workspace.id, channelAccountId: account.id })
  }

  return NextResponse.json({ success: true })
}
