import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { encryptSecret } from "@/lib/server/crypto"
import { prisma } from "@/lib/server/db"
import { hasIntegrationSettingsAccessForAuth } from "@/lib/server/permissions"
import { Provider } from "@/lib/shared/prisma-enums"
import { Role } from "@/lib/shared/workspace-role"

const connectSchema = z.object({
  phoneNumber: z.string().trim().min(4).max(32),
  apiKey: z.string().trim().min(10),
  name: z.string().trim().min(1).max(100).optional(),
  encrypted: z.boolean().optional(),
})

const resolveConnectError = (error: unknown) => {
  if (error instanceof Error) {
    if (error.message.includes("invalid input value for enum") && error.message.includes("Provider")) {
      return "httpsms provider hali DBga qo'shilmagan. Migratsiyani ishga tushiring."
    }
    return error.message
  }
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
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  try {
    const { phoneNumber, apiKey, name, encrypted } = parsed.data
    const workspaceId = auth.workspace.id
    const accessTokenEncrypted = encryptSecret(apiKey)
    const credentials = {
      encrypted: Boolean(encrypted),
      phoneNumber,
    }

    const existing = await prisma.channelAccount.findFirst({
      where: {
        workspaceId,
        provider: Provider.httpsms,
        externalId: phoneNumber,
      },
    })

    const account = existing
      ? await prisma.channelAccount.update({
          where: { id: existing.id },
          data: {
            name: name ?? existing.name ?? `SMS ${phoneNumber}`,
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
        encrypted: Boolean(credentials.encrypted),
      },
    })
  } catch (error) {
    return NextResponse.json({ error: resolveConnectError(error) }, { status: 500 })
  }
}
