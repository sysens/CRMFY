import { sendAutomationSms } from "@/lib/server/automations/sms"
import { normalizePhone } from "@/lib/server/contacts"
import { prisma } from "@/lib/server/db"
import { logger } from "@/lib/server/logger"
import { createNotifications } from "@/lib/server/notifications"
import { createQueue } from "@/lib/server/queue"
import { redis } from "@/lib/server/redis"
import { renderInboxTemplate } from "@/lib/server/templates"

export const SMS_BROADCAST_QUEUE = "sms-broadcast"

export type SmsBroadcastJob = {
  workspaceId: string
  /** Yuborgan admin: yakuniy natija shu xodimga bildirishnoma bo'lib boradi */
  userId: string
  broadcastId: string
  text: string
  /** Hali yuborilmagan kontaktlar */
  contactIds: string[]
  sentCount: number
  failedPhones: string[]
  /** Birinchi xato sababi — natijada adminga ko'rsatiladi */
  failureReason?: string
}

export const SMS_BROADCAST_CONTACT_SELECT = {
  id: true,
  name: true,
  email: true,
  phone: true,
  identities: { select: { phone: true } },
} as const

// Bitta job worker to'xtashidan oldin (50s) tugashi kerak: 2 x 10 ta SMS, har biri ko'pi bilan 20s.
const JOB_CONTACTS = 20
const SEND_CONCURRENCY = 10
const CLAIM_TTL_SECONDS = 7 * 24 * 60 * 60
const FAILED_PHONES_SHOWN = 10
const FAILURE_REASON_MAX_LENGTH = 150
const FAILURE_REASONS = new Map([
  ["sms_provider_not_configured", "SMS akkaunt ulanmagan"],
  ["sms_provider_invalid", "SMS akkauntni sozlamalarda qayta ulang"],
])
// Redis/baza vaqtincha ishlamasa, qolgan mijozlarga yuborish to'xtab qolmasin.
const MAX_ATTEMPTS = 10

const smsBroadcastQueue = createQueue<SmsBroadcastJob>(SMS_BROADCAST_QUEUE)

export function resolveSmsPhone(contact: {
  phone: string | null
  identities: Array<{ phone: string | null }>
}): string | null {
  return normalizePhone(contact.phone || contact.identities.find((identity) => identity.phone)?.phone || null)
}

export async function enqueueSmsBroadcast(job: SmsBroadcastJob): Promise<void> {
  await smsBroadcastQueue.add("send-sms-broadcast", job, { maxAttempts: MAX_ATTEMPTS })
}

/** Navbatdagi kontaktlarga yuboradi va qolganlari uchun keyingi jobni qo'yadi; oxirida adminga natijani aytadi. */
export async function processSmsBroadcastJob(job: SmsBroadcastJob): Promise<void> {
  const { workspaceId, broadcastId } = job
  const contacts = await prisma.contact.findMany({
    where: {
      workspaceId,
      deletedAt: null,
      archivedAt: null,
      id: { in: job.contactIds.slice(0, JOB_CONTACTS) },
    },
    select: SMS_BROADCAST_CONTACT_SELECT,
  })

  let sentCount = job.sentCount
  const failedPhones = [...job.failedPhones]
  let failureReason = job.failureReason

  for (let i = 0; i < contacts.length; i += SEND_CONCURRENCY) {
    await Promise.all(
      contacts.slice(i, i + SEND_CONCURRENCY).map(async (contact) => {
        const phone = resolveSmsPhone(contact)
        if (!phone) return

        // Job qayta ishga tushsa ham bitta mijozga ikkinchi SMS ketmaydi: belgi yuborishdan oldin qo'yiladi.
        const claimed = await redis.set(`sms-broadcast:${workspaceId}:${broadcastId}:${contact.id}`, "1", {
          nx: true,
          ex: CLAIM_TTL_SECONDS,
        })
        if (claimed !== "OK") return

        const result = await sendAutomationSms({
          workspaceId,
          to: phone,
          body: renderInboxTemplate(job.text, { contact: { name: contact.name, email: contact.email, phone } }),
          requestId: `sms-${broadcastId}-${contact.id}`,
          // Belgi qo'yilgan: xato jobni to'xtatsa, qayta urinish bu mijozni jimgina o'tkazib yuborardi.
        }).catch((error: unknown) => {
          logger.error({ err: error, workspaceId, broadcastId, contactId: contact.id }, "[sms-broadcast] send crashed")
          return { success: false as const, error: "ichki xatolik" }
        })
        if (result.success) {
          sentCount += 1
          return
        }
        failedPhones.push(phone)
        failureReason ??= (FAILURE_REASONS.get(result.error) ?? result.error).slice(0, FAILURE_REASON_MAX_LENGTH)
        logger.warn({ workspaceId, broadcastId, contactId: contact.id, error: result.error }, "[sms-broadcast] send failed")
      })
    )
  }

  const contactIds = job.contactIds.slice(JOB_CONTACTS)
  if (contactIds.length > 0) {
    await enqueueSmsBroadcast({ ...job, contactIds, sentCount, failedPhones, failureReason })
    return
  }

  const moreFailed = failedPhones.length - FAILED_PHONES_SHOWN
  await createNotifications([
    {
      workspaceId,
      userId: job.userId,
      title: "SMS yuborish tugadi",
      body:
        failedPhones.length === 0
          ? `${sentCount} ta mijozga SMS yuborildi.`
          : `${sentCount} ta mijozga SMS yuborildi, ${failedPhones.length} tasiga yuborilmadi: ` +
            `${failedPhones.slice(0, FAILED_PHONES_SHOWN).join(", ")}${moreFailed > 0 ? ` va yana ${moreFailed} ta` : ""}.` +
            (failureReason ? ` Sabab: ${failureReason}` : ""),
      type: "sms_broadcast",
      dedupeKey: `sms-broadcast:${broadcastId}`,
    },
  ])
}
