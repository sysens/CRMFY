import { BufferJSON, initAuthCreds, proto } from "@whiskeysockets/baileys"
import type {
  AuthenticationCreds,
  AuthenticationState,
  SignalDataSet,
  SignalDataTypeMap,
} from "@whiskeysockets/baileys"
import { prisma } from "./db"
import { encryptSecret, decryptSecret } from "./crypto"
import { logger } from "./logger"

type SignalKeyStore = Record<string, Record<string, unknown>>

/**
 * Auth state o'qib bo'lmasa (decrypt/parse xatosi) sessiya va akkaunt shu statusga
 * o'tkaziladi — UI ("xato") va integratsiya monitoringi uni allaqachon taniydi.
 * Foydalanuvchi qayta ulaganda (connect route) authState yangidan yoziladi.
 */
export const WHATSAPP_AUTH_NEEDS_REPAIR_STATUS = "error"

export class WhatsAppAuthStateCorruptError extends Error {
  readonly channelAccountId: string
  readonly reason: string

  constructor(channelAccountId: string, reason: string) {
    super(`WhatsApp auth state o'qib bo'lmadi (${reason}); qayta ulash (QR) talab qilinadi`)
    this.name = "WhatsAppAuthStateCorruptError"
    this.channelAccountId = channelAccountId
    this.reason = reason
  }
}

export function isWhatsAppAuthStateCorruptError(error: unknown): error is WhatsAppAuthStateCorruptError {
  return error instanceof WhatsAppAuthStateCorruptError
}

type ParsedAuthState =
  | { kind: "empty" }
  | { kind: "valid"; creds: AuthenticationCreds; keys: SignalKeyStore }
  | { kind: "corrupt"; reason: string; error?: unknown }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function isBlankAuthState(raw: string | null | undefined): boolean {
  if (typeof raw !== "string") return true
  const trimmed = raw.trim()
  return trimmed === "" || trimmed === "{}"
}

function parseStoredAuthState(raw: string | null | undefined): ParsedAuthState {
  if (isBlankAuthState(raw)) return { kind: "empty" }

  let data: unknown
  try {
    // decryptSecret kalit mos kelmasa SecretDecryptionError tashlaydi (yoki JSON.parse yiqiladi) → corrupt.
    data = JSON.parse(decryptSecret(raw as string), BufferJSON.reviver)
  } catch (error) {
    return { kind: "corrupt", reason: "decrypt_or_parse_failed", error }
  }

  if (!isRecord(data)) return { kind: "corrupt", reason: "not_an_object" }

  if (data.creds === undefined || data.creds === null) {
    // Yangi / tozalangan sessiya `encryptSecret("{}")` ko'rinishida saqlanadi.
    const hasKeys = isRecord(data.keys) && Object.keys(data.keys).length > 0
    return hasKeys ? { kind: "corrupt", reason: "keys_without_creds" } : { kind: "empty" }
  }

  const creds = data.creds
  if (!isRecord(creds) || !creds.noiseKey || !creds.signedIdentityKey) {
    return { kind: "corrupt", reason: "invalid_creds" }
  }

  return {
    kind: "valid",
    creds: creds as unknown as AuthenticationCreds,
    keys: isRecord(data.keys) ? (data.keys as SignalKeyStore) : {},
  }
}

export type WhatsAppAuthStateInspection = "empty" | "unregistered" | "registered" | "corrupt"

/**
 * Saqlangan authState ni socket ochmasdan tekshiradi (boot paytida qaysi sessiyalarni
 * tiklash kerakligini aniqlash uchun). "registered" — QR/pairing yakunlangan (creds.me bor).
 */
export function inspectWhatsAppAuthState(raw: string | null | undefined): WhatsAppAuthStateInspection {
  const parsed = parseStoredAuthState(raw)
  if (parsed.kind !== "valid") return parsed.kind

  const meId = parsed.creds.me?.id
  const isRegistered = (typeof meId === "string" && meId.length > 0) || parsed.creds.registered === true
  return isRegistered ? "registered" : "unregistered"
}

async function markWhatsAppAuthStateNeedsRepair(channelAccountId: string, reason: string): Promise<void> {
  // authState ga TEGMAYMIZ: haqiqiy sessiya bo'lishi mumkin (masalan, shifrlash kaliti
  // vaqtincha noto'g'ri sozlangan) — uni yangi creds bilan ustidan yozish uni yo'qotadi.
  const results = await Promise.allSettled([
    prisma.whatsAppSession.update({
      where: { channelAccountId },
      data: { status: WHATSAPP_AUTH_NEEDS_REPAIR_STATUS, qrCode: null },
    }),
    prisma.channelAccount.updateMany({
      where: { id: channelAccountId, status: { not: "disconnected" } },
      data: { status: WHATSAPP_AUTH_NEEDS_REPAIR_STATUS },
    }),
  ])

  for (const result of results) {
    if (result.status === "rejected") {
      logger.error(
        { err: result.reason, channelAccountId, reason },
        "[whatsapp-auth] failed to flag account for re-pair"
      )
    }
  }
}

/**
 * Yozuvlarni ketma-ket bajaradi va birlashtiradi (coalescing):
 * - bir vaqtda faqat bitta DB yozuvi ishlaydi (eski snapshot yangisini ustidan yoza olmaydi);
 * - ishlayotgan yozuv paytida kelgan barcha so'rovlar BITTA navbatdagi yozuvga birlashadi,
 *   u ishga tushganda eng so'nggi holatni snapshot qiladi.
 */
function createSerializedWriter(write: () => Promise<void>) {
  let running: Promise<void> | null = null
  let queued: Promise<void> | null = null
  let acceptingSaves = true

  const start = (): Promise<void> => {
    const current: Promise<void> = write().finally(() => {
      if (running === current) running = null
    })
    running = current
    return current
  }

  const save = (): Promise<void> => {
    if (!acceptingSaves) return Promise.resolve()
    if (queued) return queued
    if (!running) return start()

    const next: Promise<void> = running
      .catch(() => undefined)
      .then(() => {
        queued = null
        return start()
      })
    queued = next
    return next
  }

  const flush = async (): Promise<void> => {
    // Navbatdagi yozuv tugashi bilan running/queued yangilanishi mumkin — barqaror bo'lguncha kutamiz.
    while (queued || running) {
      await Promise.allSettled([queued, running].filter((p): p is Promise<void> => p !== null))
    }
  }

  const close = async (): Promise<void> => {
    // Yangi so'rovlar qabul qilinmaydi, lekin close dan OLDIN navbatga tushganlari yoziladi.
    acceptingSaves = false
    await flush()
  }

  return { save, flush, close }
}

export type WhatsAppAuthStateHandle = {
  state: AuthenticationState
  saveCreds: () => Promise<void>
  /** Navbatdagi barcha yozuvlar tugashini kutadi (graceful shutdown). */
  flush: () => Promise<void>
  /** Navbatni bo'shatadi va keyingi yozuvlarni o'chiradi (ataylab uzish / lease yo'qotish). */
  close: () => Promise<void>
}

export async function getPrismaAuthState(channelAccountId: string): Promise<WhatsAppAuthStateHandle> {
  const session = await prisma.whatsAppSession.findUnique({
    where: { channelAccountId },
    select: { authState: true },
  })

  if (!session) {
    throw new Error("WhatsApp session not found")
  }

  const parsed = parseStoredAuthState(session.authState)

  if (parsed.kind === "corrupt") {
    logger.error(
      { err: parsed.error, channelAccountId, reason: parsed.reason },
      "[whatsapp-auth] stored auth state is unreadable; NOT resetting it — account flagged for re-pair"
    )
    await markWhatsAppAuthStateNeedsRepair(channelAccountId, parsed.reason)
    throw new WhatsAppAuthStateCorruptError(channelAccountId, parsed.reason)
  }

  const creds: AuthenticationCreds = parsed.kind === "valid" ? parsed.creds : initAuthCreds()
  const keys: SignalKeyStore = parsed.kind === "valid" ? parsed.keys : {}

  const writer = createSerializedWriter(async () => {
    // Snapshot yozuv BOSHLANGAN paytda olinadi — undan keyingi o'zgarishlar navbatdagi yozuvga tushadi.
    const encrypted = encryptSecret(JSON.stringify({ creds, keys }, BufferJSON.replacer))
    await prisma.whatsAppSession.update({
      where: { channelAccountId },
      data: { authState: encrypted },
    })
  })

  const state: AuthenticationState = {
    creds,
    keys: {
      get: <T extends keyof SignalDataTypeMap>(type: T, ids: string[]) => {
        const data: { [id: string]: SignalDataTypeMap[T] } = {}
        for (const id of ids) {
          let value = keys[type]?.[id]
          if (value) {
            if (type === "app-state-sync-key") {
              value = proto.Message.AppStateSyncKeyData.fromObject(value as Record<string, unknown>)
            }
            data[id] = value as SignalDataTypeMap[T]
          }
        }
        return data
      },
      set: async (data: SignalDataSet) => {
        // Baileys 7.2+ har bir xabar uchun muddatsiz sir yozadi. Bu yerda barcha kalitlar bitta blob
        // bo'lib qayta yoziladi, shuning uchun ular saqlanmaydi (Baileys oxirgilarini xotirada tutadi).
        const { "message-secret": _messageSecrets, ...stored } = data
        if (Object.keys(stored).length === 0) return
        const categories = stored as unknown as Record<string, Record<string, unknown> | null | undefined>
        for (const category in categories) {
          const entries = categories[category]
          if (!entries) continue
          if (!keys[category]) keys[category] = {}
          for (const id in entries) {
            const value = entries[id]
            if (value) {
              keys[category][id] = value
            } else {
              delete keys[category][id]
            }
          }
        }
        // Awaited: Baileys tranzaksiyasi xatoni ko'radi va qayta urinadi (commitWithRetry).
        await writer.save()
      },
    },
  }

  return {
    state,
    saveCreds: writer.save,
    flush: writer.flush,
    close: writer.close,
  }
}
