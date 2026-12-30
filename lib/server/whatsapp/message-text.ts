import type { proto } from "@whiskeysockets/baileys"

/**
 * WhatsApp'ning matnsiz xabarlari (joylashuv, kontakt) uchun suhbatda o'qiladigan matn.
 * Joylashuv havolasi inbox'ning o'zi yuboradigan ko'rinishda: MessageBubble uni xarita qilib chizadi.
 */

export const UNSUPPORTED_WHATSAPP_MESSAGE_TEXT = "Bu turdagi xabarni CRM ko'rsata olmaydi"

export function formatWhatsAppLocation(location: {
  latitude: number
  longitude: number
  name?: string | null
  address?: string | null
}): string {
  const place = [location.name, location.address].filter(Boolean).join(", ")
  const link = `Joylashuv: https://www.google.com/maps?q=${location.latitude},${location.longitude}`
  return place ? `${link}\n${place}` : link
}

export function formatWhatsAppContact(contact: {
  name?: string | null
  phones: Array<string | null | undefined>
}): string {
  return `Kontakt: ${[contact.name, ...contact.phones].filter(Boolean).join(", ") || "noma'lum"}`
}

const VCARD_PHONE_LINE = /^(?:item\d+\.)?TEL[^:\r\n]*:(.+)$/gim

/** WhatsApp Web'ning xizmat xabarlari (reaksiya, tahrir, o'chirish, albom sarlavhasi...): suhbatga yozilmaydi. */
const WHATSAPP_SERVICE_CONTENT = new Set([
  "senderKeyDistributionMessage",
  "fastRatchetKeySenderKeyDistributionMessage",
  "protocolMessage",
  "reactionMessage",
  "encReactionMessage",
  "pollUpdateMessage",
  "pollResultSnapshotMessage",
  "keepInChatMessage",
  "pinInChatMessage",
  "deviceSentMessage",
  "editedMessage",
  "stickerSyncRmrMessage",
  "botInvokeMessage",
  "encCommentMessage",
  "encEventResponseMessage",
  "placeholderMessage",
  "secretEncryptedMessage",
  "albumMessage",
  "scheduledCallEditMessage",
  "statusMentionMessage",
  "groupStatusMentionMessage",
  "statusNotificationMessage",
  "limitSharingMessage",
])

/** WhatsApp Web xabarining matn va fayldan boshqa turlari; xizmat xabari uchun bo'sh qator. */
export function describeWhatsAppWebMessage(message: proto.IMessage): string {
  const location = message.locationMessage ?? message.liveLocationMessage
  if (typeof location?.degreesLatitude === "number" && typeof location.degreesLongitude === "number") {
    return formatWhatsAppLocation({
      latitude: location.degreesLatitude,
      longitude: location.degreesLongitude,
      name: message.locationMessage?.name,
      address: message.locationMessage?.address,
    })
  }

  const contacts = message.contactMessage ? [message.contactMessage] : message.contactsArrayMessage?.contacts
  if (contacts?.length) {
    return contacts
      .map((contact) =>
        formatWhatsAppContact({
          name: contact.displayName,
          phones: Array.from((contact.vcard ?? "").matchAll(VCARD_PHONE_LINE), (match) => match[1]?.trim()),
        })
      )
      .join("\n")
  }

  const reply =
    message.buttonsResponseMessage?.selectedDisplayText ||
    message.buttonsResponseMessage?.selectedButtonId ||
    message.templateButtonReplyMessage?.selectedDisplayText ||
    message.templateButtonReplyMessage?.selectedId ||
    message.listResponseMessage?.title ||
    message.listResponseMessage?.singleSelectReply?.selectedRowId ||
    message.interactiveResponseMessage?.body?.text
  if (reply) return reply

  const hasChatContent = Object.entries(message).some(
    ([type, content]) => content && type.includes("Message") && !WHATSAPP_SERVICE_CONTENT.has(type)
  )
  return hasChatContent ? UNSUPPORTED_WHATSAPP_MESSAGE_TEXT : ""
}
