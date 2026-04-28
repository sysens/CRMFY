import { describe, expect, it } from "vitest"
import { DisconnectReason } from "@whiskeysockets/baileys"

import {
  describeWhatsAppDisconnectReason,
  isTerminalWhatsAppDisconnect,
  isTransientWhatsAppMediaAckStreamError,
  parseWhatsAppDisconnectErrorData,
} from "@/lib/server/whatsapp/disconnect-policy"

describe("WhatsApp disconnect policy", () => {
  it("treats media ack stream errors as transient even when Baileys reports badSession", () => {
    const errorData = parseWhatsAppDisconnectErrorData({
      tag: "stream:error",
      content: [
        {
          tag: "ack",
          attrs: {
            class: "message",
            type: "media",
            id: "test-media-ack",
          },
        },
      ],
    })

    expect(isTransientWhatsAppMediaAckStreamError(errorData)).toBe(true)
    expect(isTerminalWhatsAppDisconnect(DisconnectReason.badSession, errorData)).toBe(false)
  })

  it("keeps real bad sessions terminal", () => {
    const errorData = parseWhatsAppDisconnectErrorData({
      tag: "stream:error",
      content: [
        {
          tag: "not-ack",
          attrs: {
            class: "message",
            type: "media",
          },
        },
      ],
    })

    expect(isTransientWhatsAppMediaAckStreamError(errorData)).toBe(false)
    expect(isTerminalWhatsAppDisconnect(DisconnectReason.badSession, errorData)).toBe(true)
    expect(describeWhatsAppDisconnectReason(DisconnectReason.badSession)).toBe("whatsapp_bad_session")
  })
})
