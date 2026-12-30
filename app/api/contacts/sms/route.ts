import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { prisma } from "@/lib/server/db"
import { hasPermissionForAuth } from "@/lib/server/permissions"
import { decryptSecret } from "@/lib/server/crypto"
import { logger } from "@/lib/server/logger"
import { redis } from "@/lib/server/redis"
import { enqueueSmsBroadcast, resolveSmsPhone, SMS_BROADCAST_CONTACT_SELECT } from "@/lib/server/sms-broadcast"
import { Provider } from "@/lib/shared/prisma-enums"
import { Role } from "@/lib/shared/workspace-role"

const MAX_CONTACTS = 5000
const MAX_TEXT_LENGTH = 1000

const smsSchema = z
  .object({
    // Bir xil yuborish takrorlansa (ikki marta bosish, uzilgan so'rov) SMS ikkinchi marta ketmasligi uchun.
    broadcastId: z.string().regex(/^[A-Za-z0-9-]{8,64}$/),
    // Yuborish navbatda bo'lib-bo'lib bajariladi, shuning uchun chegara faqat so'rov hajmi uchun
    contactIds: z.array(z.string()).max(MAX_CONTACTS).optional(),
    sendToAll: z.boolean().optional(),
    text: z.string().trim().min(1).max(MAX_TEXT_LENGTH),
  })
  .refine((data) => data.sendToAll || (data.contactIds && data.contactIds.length > 0), {
    message: "contactIds yoki sendToAll talab qilinadi",
    path: ["contactIds"],
  })

const IDEMPOTENCY_TTL_SECONDS = 24 * 60 * 60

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
    return NextResponse.json(
      {
        error: `SMS yuborilmadi: matn ${MAX_TEXT_LENGTH} belgidan, tanlangan mijozlar ${MAX_CONTACTS} tadan oshmasligi kerak`,
        issues: parsed.error.flatten(),
      },
      { status: 400 }
    )
  }

  const { broadcastId, contactIds, sendToAll, text } = parsed.data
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

  const creds = smsAccount.credentials as { phoneNumber?: string } | null
  const from = smsAccount.externalId || creds?.phoneNumber
  if (!from) {
    return NextResponse.json({ error: "SMS from raqami topilmadi" }, { status: 400 })
  }

  const contacts = await prisma.contact.findMany({
    where: {
      workspaceId,
      deletedAt: null,
      archivedAt: null,
      ...(sendToAll ? {} : { id: { in: contactIds ?? [] } }),
    },
    select: SMS_BROADCAST_CONTACT_SELECT,
  })

  // Bitta raqam bir nechta kontaktda bo'lsa ham unga bitta SMS boradi.
  const contactIdByPhone = new Map<string, string>()
  for (const contact of contacts) {
    const phone = resolveSmsPhone(contact)
    if (phone && !contactIdByPhone.has(phone)) contactIdByPhone.set(phone, contact.id)
  }

  const queuedCount = contactIdByPhone.size
  if (queuedCount === 0) {
    return NextResponse.json({ error: "Telefon raqami bo'lgan kontakt topilmadi" }, { status: 400 })
  }

  const idempotencyKey = `idem:sms-broadcast:${workspaceId}:${broadcastId}`
  try {
    const acquired = await redis.set(idempotencyKey, String(queuedCount), { nx: true, ex: IDEMPOTENCY_TTL_SECONDS })
    if (acquired !== "OK") {
      return NextResponse.json({ queuedCount: Number(await redis.get(idempotencyKey)) }, { status: 202 })
    }
    await enqueueSmsBroadcast({
      workspaceId,
      userId: auth.user.id,
      broadcastId,
      text,
      contactIds: Array.from(contactIdByPhone.values()),
      sentCount: 0,
      failedPhones: [],
    }).catch(async (error: unknown) => {
      await redis.del(idempotencyKey).catch(() => undefined)
      throw error
    })
  } catch (error) {
    logger.error({ err: error, workspaceId }, "[sms-broadcast] failed to enqueue")
    return NextResponse.json({ error: "Xizmat vaqtincha mavjud emas, keyinroq qayta urining" }, { status: 503 })
  }

  return NextResponse.json({ queuedCount }, { status: 202 })
}
