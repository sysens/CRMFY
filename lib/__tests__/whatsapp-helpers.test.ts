import { beforeEach, describe, expect, it, vi } from "vitest"

const { redisEval } = vi.hoisted(() => ({ redisEval: vi.fn() }))

vi.mock("@/lib/server/redis", () => ({
  redis: {
    eval: redisEval,
  },
}))

vi.mock("@/lib/server/logger", () => ({
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}))

import { getWhatsAppPhoneFromJid, isWhatsAppLidJid, resolveWhatsAppPhone } from "@/lib/server/whatsapp/jid"
import { describeWhatsAppWebMessage } from "@/lib/server/whatsapp/message-text"
import { isValidInternalSecret, whatsAppSendRequestSchema } from "@/lib/server/whatsapp/internal-request"
import {
  acquireWhatsAppSocketLease,
  getWhatsAppSocketLeaseInstanceToken,
  getWhatsAppSocketLeaseKey,
  releaseWhatsAppSocketLease,
} from "@/lib/server/whatsapp/socket-lease"

describe("WhatsApp Web messages without text or a file", () => {
  it.each([
    [
      "a location",
      { locationMessage: { degreesLatitude: 41.31, degreesLongitude: 69.24, name: "Ofis" } },
      "Joylashuv: https://www.google.com/maps?q=41.31,69.24\nOfis",
    ],
    ["a live location", { liveLocationMessage: { degreesLatitude: 0, degreesLongitude: 69 } }, "Joylashuv: https://www.google.com/maps?q=0,69"],
    [
      "contact cards",
      {
        contactsArrayMessage: {
          contacts: [
            {
              displayName: "Vali",
              vcard: "BEGIN:VCARD\r\nFN:Vali\r\nitem1.TEL;waid=998905554433:+998 90 555 44 33\r\nTEL;type=HOME:+998 71 200 00 00\r\nEND:VCARD",
            },
            { displayName: "Olim" },
          ],
        },
      },
      "Kontakt: Vali, +998 90 555 44 33, +998 71 200 00 00\nKontakt: Olim",
    ],
    ["a button reply", { templateButtonReplyMessage: { selectedId: "id-1", selectedDisplayText: "Ha" } }, "Ha"],
    ["a list reply", { listResponseMessage: { singleSelectReply: { selectedRowId: "row-1" } } }, "row-1"],
    ["a poll", { pollCreationMessageV3: { name: "Qaysi kurs?" } }, "Bu turdagi xabarni CRM ko'rsata olmaydi"],
    ["a reaction", { reactionMessage: { text: "+" }, messageContextInfo: {} }, ""],
    ["an edit or deletion", { protocolMessage: { type: 14 } }, ""],
  ])("describes %s", (_name, message, text) => {
    expect(describeWhatsAppWebMessage(message)).toBe(text)
  })
})

describe("WhatsApp JID helpers", () => {
  it("derives the phone only from phone-number JIDs", () => {
    expect(getWhatsAppPhoneFromJid("998901234567@s.whatsapp.net")).toBe("+998901234567")
    expect(getWhatsAppPhoneFromJid("998901234567:12@s.whatsapp.net")).toBe("+998901234567")
    expect(getWhatsAppPhoneFromJid("78023030218781@lid")).toBeNull()
    expect(getWhatsAppPhoneFromJid("120363000000000000@g.us")).toBeNull()
    expect(getWhatsAppPhoneFromJid(undefined)).toBeNull()
    expect(isWhatsAppLidJid("78023030218781@lid")).toBe(true)
  })

  it("falls back to the alternate (PN) JID for LID chats", () => {
    expect(resolveWhatsAppPhone("78023030218781@lid", "998901234567@s.whatsapp.net")).toBe("+998901234567")
    expect(resolveWhatsAppPhone("78023030218781@lid", undefined)).toBeNull()
    expect(resolveWhatsAppPhone("998901234567@s.whatsapp.net", "78023030218781@lid")).toBe("+998901234567")
  })
})

describe("WhatsApp internal request helpers", () => {
  it("compares the internal secret safely", () => {
    expect(isValidInternalSecret("s3cret", "s3cret")).toBe(true)
    expect(isValidInternalSecret("s3cret-but-longer", "s3cret")).toBe(false)
    expect(isValidInternalSecret("", "s3cret")).toBe(false)
    expect(isValidInternalSecret(["s3cret"], "s3cret")).toBe(false)
    expect(isValidInternalSecret(undefined, "s3cret")).toBe(false)
    expect(isValidInternalSecret("s3cret", "")).toBe(false)
  })

  it("accepts media-only sends and keeps media fields", () => {
    const parsed = whatsAppSendRequestSchema.safeParse({
      channelAccountId: "acc-1",
      chatId: "998901234567@s.whatsapp.net",
      text: "",
      media: { url: "https://cdn.example.com/a.jpg", mediaType: "image/jpeg", fileName: "a.jpg" },
    })
    expect(parsed.success).toBe(true)
    if (parsed.success) {
      expect(parsed.data.media).toEqual({
        url: "https://cdn.example.com/a.jpg",
        mediaType: "image/jpeg",
        fileName: "a.jpg",
      })
      expect(parsed.data.text).toBe("")
    }
  })

  it("tolerates empty/null media fileName", () => {
    const parsed = whatsAppSendRequestSchema.safeParse({
      channelAccountId: "acc-1",
      chatId: "x@s.whatsapp.net",
      media: { url: "https://cdn.example.com/doc.pdf", mediaType: "application/pdf", fileName: "" },
    })
    expect(parsed.success).toBe(true)
    if (parsed.success) expect(parsed.data.media?.fileName).toBeUndefined()
  })

  it("rejects sends without text and media, and non-http media URLs", () => {
    expect(
      whatsAppSendRequestSchema.safeParse({ channelAccountId: "acc-1", chatId: "x@s.whatsapp.net", text: "  " }).success
    ).toBe(false)
    expect(
      whatsAppSendRequestSchema.safeParse({
        channelAccountId: "acc-1",
        chatId: "x@s.whatsapp.net",
        media: { url: "file:///etc/passwd", mediaType: "application/octet-stream" },
      }).success
    ).toBe(false)
    expect(
      whatsAppSendRequestSchema.safeParse({ channelAccountId: "acc-1", chatId: "x@s.whatsapp.net", text: "Salom" })
        .success
    ).toBe(true)
  })
})

describe("WhatsApp socket lease", () => {
  beforeEach(() => {
    redisEval.mockReset()
  })

  it("maps the Lua result to acquired / held_by_other", async () => {
    redisEval.mockResolvedValueOnce(1)
    await expect(acquireWhatsAppSocketLease("acc-1")).resolves.toBe("acquired")

    redisEval.mockResolvedValueOnce(0)
    await expect(acquireWhatsAppSocketLease("acc-1")).resolves.toBe("held_by_other")

    const [, keys, args] = redisEval.mock.calls[0]!
    expect(keys).toEqual([getWhatsAppSocketLeaseKey("acc-1")])
    expect(args[0]).toBe(getWhatsAppSocketLeaseInstanceToken())
  })

  it("degrades to unavailable when redis fails (fail-open decision is the caller's)", async () => {
    redisEval.mockRejectedValueOnce(new Error("redis down"))
    await expect(acquireWhatsAppSocketLease("acc-1")).resolves.toBe("unavailable")
  })

  it("releases with compare-and-delete and never throws", async () => {
    redisEval.mockResolvedValueOnce(1)
    await releaseWhatsAppSocketLease("acc-1")
    const [script, keys, args] = redisEval.mock.calls[0]!
    expect(script).toContain("DEL")
    expect(keys).toEqual([getWhatsAppSocketLeaseKey("acc-1")])
    expect(args).toEqual([getWhatsAppSocketLeaseInstanceToken()])

    redisEval.mockRejectedValueOnce(new Error("redis down"))
    await expect(releaseWhatsAppSocketLease("acc-1")).resolves.toBeUndefined()
  })
})
