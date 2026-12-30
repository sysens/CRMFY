import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { encryptSecret } from "@/lib/server/crypto"
import { prisma } from "@/lib/server/db"
import { hasIntegrationSettingsAccessForAuth } from "@/lib/server/permissions"
import { checkSmtpAccount } from "@/lib/server/workspace-email"
import { isWorkspaceRootAdmin } from "@/lib/server/workspace-root-admin"
import { Provider } from "@/lib/shared/prisma-enums"
import { softDisconnectChannelAccount } from "../../_lib/channel-account-lifecycle"

const INVALID_FROM = "From email noto'g'ri"
const INVALID_REPLY_TO = "Reply-to email noto'g'ri"
const INVALID_HOST = "SMTP host noto'g'ri. Masalan: smtp.gmail.com"
const INVALID_PORT = "Port 1 dan 65535 gacha bo'lgan son bo'lishi kerak"
const INVALID_USERNAME = "SMTP username kiritilmagan yoki juda uzun"
const INVALID_PASSWORD = "SMTP password kiritilmagan yoki juda uzun"

const connectSchema = z.object({
  name: z.string().trim().min(1).max(100, "From nomi 100 ta belgidan oshmasin").optional(),
  fromEmail: z.string().trim().email(INVALID_FROM).max(254, INVALID_FROM),
  fromName: z.string().trim().max(100, "From nomi 100 ta belgidan oshmasin").optional(),
  replyTo: z.string().trim().max(254, INVALID_REPLY_TO).email(INVALID_REPLY_TO).or(z.literal("")).optional(),
  smtpHost: z.string().trim().min(3, INVALID_HOST).max(200, INVALID_HOST),
  smtpPort: z
    .number({ error: INVALID_PORT })
    .int(INVALID_PORT)
    .min(1, INVALID_PORT)
    .max(65535, INVALID_PORT),
  secure: z.boolean(),
  username: z.string().trim().min(1, INVALID_USERNAME).max(254, INVALID_USERNAME),
  password: z.string().min(1, INVALID_PASSWORD).max(500, INVALID_PASSWORD),
})

export async function POST(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership || !(await hasIntegrationSettingsAccessForAuth(auth, "edit"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }
  if (!isWorkspaceRootAdmin(auth)) {
    return NextResponse.json({ error: "Only workspace root admin can connect email" }, { status: 403 })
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

  const data = parsed.data
  const problem = await checkSmtpAccount(data, { username: data.username, password: data.password })
  if (problem) return NextResponse.json({ error: problem }, { status: 400 })

  const workspaceId = auth.workspace.id
  const accessTokenEncrypted = encryptSecret(JSON.stringify({
    username: data.username,
    password: data.password,
  }))
  const credentials = {
    smtpHost: data.smtpHost,
    smtpPort: data.smtpPort,
    secure: data.secure,
    fromEmail: data.fromEmail,
    fromName: data.fromName || null,
    replyTo: data.replyTo || null,
  }

  const existing = await prisma.channelAccount.findFirst({
    where: {
      workspaceId,
      provider: Provider.email,
      externalId: data.fromEmail,
    },
  })

  // Xatlar bitta manzildan ketadi: oxirgi ulangani qoladi, avvalgisi uziladi. Yarmida to'xtasa ikkalasi ham o'zgarmaydi.
  const account = await prisma.$transaction(async (tx) => {
    const saved = existing
      ? await tx.channelAccount.update({
          where: { id: existing.id },
          data: {
            name: data.name ?? existing.name ?? data.fromEmail,
            accessTokenEncrypted,
            status: "active",
            disconnectedAt: null,
            credentials,
          },
        })
      : await tx.channelAccount.create({
          data: {
            workspaceId,
            userId: auth.user.id,
            provider: Provider.email,
            name: data.name ?? data.fromEmail,
            externalId: data.fromEmail,
            accessTokenEncrypted,
            status: "active",
            credentials,
          },
        })

    const others = await tx.channelAccount.findMany({
      where: { workspaceId, provider: Provider.email, id: { not: saved.id }, status: { not: "disconnected" } },
      select: { id: true },
    })
    for (const other of others) {
      await softDisconnectChannelAccount({ workspaceId, channelAccountId: other.id }, tx)
    }
    return saved
  })

  return NextResponse.json({
    account: {
      id: account.id,
      name: account.name,
      fromEmail: account.externalId,
      status: account.status,
    },
  })
}
