import { NextRequest, NextResponse } from "next/server"

import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { prisma } from "@/lib/server/db"
import { hasIntegrationSettingsAccessForAuth } from "@/lib/server/permissions"
import { isWorkspaceRootAdmin } from "@/lib/server/workspace-root-admin"
import { Provider } from "@/lib/shared/prisma-enums"
import { softDisconnectChannelAccount } from "../../_lib/channel-account-lifecycle"

type EmailCredentials = {
  smtpHost?: string
  smtpPort?: number
  secure?: boolean
  fromEmail?: string
  fromName?: string | null
  replyTo?: string | null
}

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Sessiya muddati tugadi, qayta kiring" }, { status: 401 })
  if (!auth.membership || !(await hasIntegrationSettingsAccessForAuth(auth, "view"))) {
    return NextResponse.json({ error: "Sizda bu amalni bajarish huquqi yo'q." }, { status: 403 })
  }
  if (!isWorkspaceRootAdmin(auth)) {
    return NextResponse.json({ error: "Email sozlamalarini faqat bosh administrator ko'ra oladi." }, { status: 403 })
  }

  const accounts = await prisma.channelAccount.findMany({
    where: { workspaceId: auth.workspace.id, provider: Provider.email, status: { not: "disconnected" } },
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
      const credentials = (account.credentials ?? {}) as EmailCredentials
      return {
        id: account.id,
        name: account.name,
        fromEmail: account.externalId,
        status: account.status,
        smtpHost: credentials.smtpHost ?? null,
        smtpPort: credentials.smtpPort ?? null,
        secure: Boolean(credentials.secure),
        fromName: credentials.fromName ?? null,
        replyTo: credentials.replyTo ?? null,
        createdAt: account.createdAt,
      }
    }),
  })
}

export async function DELETE(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Sessiya muddati tugadi, qayta kiring" }, { status: 401 })
  if (!auth.membership || !(await hasIntegrationSettingsAccessForAuth(auth, "edit"))) {
    return NextResponse.json({ error: "Sizda bu amalni bajarish huquqi yo'q." }, { status: 403 })
  }
  if (!isWorkspaceRootAdmin(auth)) {
    return NextResponse.json({ error: "Email sozlamalarini faqat bosh administrator o'zgartira oladi." }, { status: 403 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })

  const id = new URL(req.url).searchParams.get("id")
  if (!id) {
    return NextResponse.json({ error: "id talab qilinadi" }, { status: 400 })
  }

  const account = await prisma.channelAccount.findFirst({
    where: {
      id,
      workspaceId: auth.workspace.id,
      provider: Provider.email,
    },
    select: { id: true },
  })
  if (account) {
    // Soft disconnect also wipes the stored SMTP secret.
    await softDisconnectChannelAccount({ workspaceId: auth.workspace.id, channelAccountId: account.id })
  }

  return NextResponse.json({ success: true })
}
