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

export function isTransientWhatsAppMediaAckStreamError(
  errorData: WhatsAppDisconnectErrorData | undefined
): boolean {
  if (errorData?.tag !== "stream:error") return false

  return Boolean(
    errorData.content?.some(
      (node) =>
        node.tag === "ack" &&
        node.attrs?.class === "message" &&
        node.attrs?.type === "media"
    )
  )
}

export function isTerminalWhatsAppDisconnect(
  statusCode: number | undefined,
  errorData: WhatsAppDisconnectErrorData | undefined
): boolean {
  if (isTransientWhatsAppMediaAckStreamError(errorData)) {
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
