import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { prisma } from "@/lib/server/db"
import { hasPermissionForAuth } from "@/lib/server/permissions"
import { decryptSecret } from "@/lib/server/crypto"
import { sendHttpsmsMessage } from "@/lib/server/httpsms-client"
import { normalizePhone } from "@/lib/server/contacts"
import { Provider } from "@/lib/shared/prisma-enums"
import { Role } from "@/lib/shared/workspace-role"

const smsSchema = z
  .object({
    contactIds: z.array(z.string()).max(200).optional(),
    sendToAll: z.boolean().optional(),
    text: z.string().trim().min(1).max(1000),
  })
  .refine((data) => data.sendToAll || (data.contactIds && data.contactIds.length > 0), {
    message: "contactIds yoki sendToAll talab qilinadi",
    path: ["contactIds"],
  })

type ContactRow = {
  id: string
  name: string | null
  phone: string | null
  identities: Array<{ phone: string | null }>
}

type SmsRecipient = {
  contactId: string
  name: string | null
  phone: string
}

type SendResult = {
  contactId: string
  phone: string
  success: boolean
  error?: string
  messageId?: string
  requestId?: string
}

const BATCH_SIZE = 10

export async function POST(req: NextRequest) {
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })

  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (auth.membership.role !== Role.admin && !auth.user.isAdmin) {
    return NextResponse.json({ error: "Only admins can send SMS" }, { status: 403 })
  }

  const [canViewContacts, canSendMessages] = await Promise.all([
    hasPermissionForAuth(auth, "contacts:view_all"),
    hasPermissionForAuth(auth, "inbox:create_all"),
  ])

  if (!canViewContacts) {
    return NextResponse.json({ error: "Forbidden: Missing permission contacts:view_all" }, { status: 403 })
  }
  if (!canSendMessages) {
    return NextResponse.json({ error: "Forbidden: Missing permission inbox:create_all" }, { status: 403 })
  }

  const parsed = smsSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const { contactIds, sendToAll, text } = parsed.data
  const workspaceId = auth.workspace.id

  const smsAccount = await prisma.channelAccount.findFirst({
    where: {
      workspaceId,
      provider: Provider.httpsms,
      status: "active",
    },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      accessTokenEncrypted: true,
      externalId: true,
      credentials: true,
    },
  })

  if (!smsAccount) {
    return NextResponse.json({ error: "SMS akkaunt ulanmagan" }, { status: 400 })
  }

  const apiKey = decryptSecret(smsAccount.accessTokenEncrypted)
  if (!apiKey) {
    return NextResponse.json({ error: "SMS API key topilmadi" }, { status: 400 })
  }

  const creds = smsAccount.credentials as { encrypted?: boolean; phoneNumber?: string } | null
  const from = smsAccount.externalId || creds?.phoneNumber
  if (!from) {
    return NextResponse.json({ error: "SMS from raqami topilmadi" }, { status: 400 })
  }

  const rawContacts = (await prisma.contact.findMany({
    where: {
      workspaceId,
      deletedAt: null,
      archivedAt: null,
      ...(sendToAll ? {} : { id: { in: contactIds ?? [] } }),
    },
    select: {
      id: true,
      name: true,
      phone: true,
      identities: { select: { phone: true } },
    },
  })) as ContactRow[]

  const recipients: SmsRecipient[] = rawContacts
    .map((contact) => {
      const phoneCandidate =
        contact.phone ||
        contact.identities.find((identity) => Boolean(identity.phone))?.phone ||
        null
      const normalized = normalizePhone(phoneCandidate)
      if (!normalized) return null
      return {
        contactId: contact.id,
        name: contact.name,
        phone: normalized,
      }
    })
    .filter((item): item is SmsRecipient => Boolean(item))

  if (recipients.length === 0) {
    return NextResponse.json({ error: "Telefon raqami bo'lgan kontakt topilmadi" }, { status: 400 })
  }

  const results: SendResult[] = []
  let successCount = 0
  let errorCount = 0

  for (let i = 0; i < recipients.length; i += BATCH_SIZE) {
    const batch = recipients.slice(i, i + BATCH_SIZE)
    const batchResults = await Promise.allSettled(
      batch.map(async (recipient) => {
        const requestId = `sms-${recipient.contactId}-${Date.now()}`
        const response = await sendHttpsmsMessage({
          apiKey,
          from,
          to: recipient.phone,
          content: text,
          encrypted: Boolean(creds?.encrypted),
          requestId,
        })
        return {
          contactId: recipient.contactId,
          phone: recipient.phone,
          success: true,
          messageId: response.id,
          requestId: response.requestId ?? requestId,
        } satisfies SendResult
      })
    )

    batchResults.forEach((result, idx) => {
      if (result.status === "fulfilled") {
        results.push(result.value)
        successCount += 1
        return
      }

      const fallback = batch[idx]
      const errorMessage = result.reason instanceof Error ? result.reason.message : "Unknown error"
      results.push({
        contactId: fallback.contactId,
        phone: fallback.phone,
        success: false,
        error: errorMessage,
      })
      errorCount += 1
    })
  }

  return NextResponse.json({
    successCount,
    errorCount,
    total: recipients.length,
    results,
  })
}
