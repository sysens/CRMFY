import { DisconnectReason } from "@whiskeysockets/baileys"

export type WhatsAppDisconnectContentNode = {
  tag?: string
  attrs?: {
    class?: string
    id?: string
    type?: string
  }
}

export type WhatsAppDisconnectErrorData = {
  tag?: string
  content?: WhatsAppDisconnectContentNode[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null
}

function readStringField(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key]
  return typeof value === "string" ? value : undefined
}

function readDisconnectContentNode(value: unknown): WhatsAppDisconnectContentNode | undefined {
  if (!isRecord(value)) return undefined

  const attrsValue = value.attrs
  const attrs = isRecord(attrsValue)
    ? {
        class: readStringField(attrsValue, "class"),
        id: readStringField(attrsValue, "id"),
        type: readStringField(attrsValue, "type"),
      }
    : undefined

  const node: WhatsAppDisconnectContentNode = {
    tag: readStringField(value, "tag"),
  }

  if (attrs) {
    node.attrs = attrs
  }

  return node.tag || node.attrs ? node : undefined
}

export function parseWhatsAppDisconnectErrorData(value: unknown): WhatsAppDisconnectErrorData | undefined {
  if (!isRecord(value)) return undefined

  const content = Array.isArray(value.content)
    ? value.content
        .map(readDisconnectContentNode)
        .filter((node): node is WhatsAppDisconnectContentNode => Boolean(node))
    : undefined

  const errorData: WhatsAppDisconnectErrorData = {
    tag: readStringField(value, "tag"),
  }

  if (content && content.length > 0) {
    errorData.content = content
  }

  return errorData.tag || errorData.content ? errorData : undefined
}

/**
 * stream:error tipidagi ACK xatolarini transient deb belgilaymiz.
 * Baileys bu xatolarda statusCode=500 (badSession) qaytaradi, lekin
 * aslida sessiya buzilmaydi — shunchaki bitta notification ACK fail
 * bo'ldi. Bunday holatda reconnect qilish kerak, sessiyani o'chirish
 * mumkin emas (aks holda QR scan qaytadan talab etiladi).
 *
 * Quyidagi turlarni hisobga olamiz:
 *   - <ack class="message" type="media">    — media (rasm/video) ACK
 *   - <ack class="notification" type="devices">  — multi-device ro'yxati ACK
 *   - <ack class="notification" type="account_sync">  — kontaktlar sync ACK
 *   - <ack class="receipt">                  — receipt ACK
 */
export function isTransientWhatsAppMediaAckStreamError(
  errorData: WhatsAppDisconnectErrorData | undefined
): boolean {
  return isTransientWhatsAppAckStreamError(errorData)
}

const TRANSIENT_ACK_CLASS_TYPES: Array<{ class: string; types?: string[] }> = [
  { class: "message", types: ["media"] },
  { class: "notification", types: ["devices", "account_sync", "contacts", "encrypt", "picture", "server_sync"] },
  { class: "receipt" }, // har qanday receipt ACK
]

export function isTransientWhatsAppAckStreamError(
  errorData: WhatsAppDisconnectErrorData | undefined
): boolean {
  if (errorData?.tag !== "stream:error") return false

  return Boolean(
    errorData.content?.some((node) => {
      if (node.tag !== "ack") return false
      const klass = node.attrs?.class
      const type = node.attrs?.type
      if (!klass) return false

      return TRANSIENT_ACK_CLASS_TYPES.some((rule) => {
        if (rule.class !== klass) return false
        if (!rule.types) return true
        if (!type) return false
        return rule.types.includes(type)
      })
    })
  )
}

export function isTerminalWhatsAppDisconnect(
  statusCode: number | undefined,
  errorData: WhatsAppDisconnectErrorData | undefined
): boolean {
  // Transient ACK stream xatolar uchun statusCode 500 (badSession) qaytsa ham
  // sessiyani terminal deb hisoblamaymiz — reconnect qilamiz.
  if (isTransientWhatsAppAckStreamError(errorData)) {
    return false
  }

  return (
    statusCode === DisconnectReason.loggedOut ||
    statusCode === DisconnectReason.connectionReplaced ||
    statusCode === DisconnectReason.multideviceMismatch ||
    statusCode === DisconnectReason.badSession ||
    statusCode === DisconnectReason.forbidden
  )
}

export function describeWhatsAppDisconnectReason(statusCode: number | undefined): string {
  switch (statusCode) {
    case DisconnectReason.loggedOut:
      return "whatsapp_logged_out"
    case DisconnectReason.connectionReplaced:
      return "whatsapp_connection_replaced"
    case DisconnectReason.multideviceMismatch:
      return "whatsapp_multidevice_mismatch"
    case DisconnectReason.badSession:
      return "whatsapp_bad_session"
    case DisconnectReason.forbidden:
      return "whatsapp_forbidden"
    default:
      return "whatsapp_connection_closed"
  }
}
