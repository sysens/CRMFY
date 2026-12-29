import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { encryptSecret } from "@/lib/server/crypto"
import { prisma } from "@/lib/server/db"
import { hasIntegrationSettingsAccessForAuth } from "@/lib/server/permissions"
import { isWorkspaceRootAdmin } from "@/lib/server/workspace-root-admin"
import { Provider } from "@/lib/shared/prisma-enums"

const connectSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  fromEmail: z.string().trim().email().max(254),
  fromName: z.string().trim().max(100).optional(),
  replyTo: z.union([z.string().trim().email().max(254), z.literal("")]).optional(),
  smtpHost: z.string().trim().min(3).max(200),
  smtpPort: z.number().int().min(1).max(65535),
  secure: z.boolean(),
  username: z.string().trim().min(1).max(254),
  password: z.string().min(1).max(500),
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
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const data = parsed.data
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

  const account = existing
    ? await prisma.channelAccount.update({
        where: { id: existing.id },
        data: {
          name: data.name ?? existing.name ?? data.fromEmail,
          accessTokenEncrypted,
          status: "active",
          disconnectedAt: null,
          credentials,
        },
      })
    : await prisma.channelAccount.create({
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

  return NextResponse.json({
    account: {
      id: account.id,
      name: account.name,
      fromEmail: account.externalId,
      status: account.status,
    },
  })
}
