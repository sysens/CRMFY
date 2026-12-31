import { describe, expect, it } from "vitest"

import type { Message } from "@/lib/types/inbox"
import { keepNewerMessages, mergeLatestMessagePage } from "../use-inbox-messages"

const message = (minute: number, extra: Partial<Message> = {}) =>
  ({
    id: `m-${minute}`,
    direction: "in",
    text: "",
    status: "sent",
    createdAt: `2026-10-02T10:${String(minute).padStart(2, "0")}:00.000Z`,
    ...extra,
  }) as Message

const ids = (messages: Message[]) => messages.map((item) => item.id)

describe("mergeLatestMessagePage", () => {
  const loaded = [message(1), message(2), message(3), message(4)]

  it("keeps older messages the operator already loaded, with their cursor", () => {
    const page = { messages: [message(3), message(4), message(5)], nextCursor: "m-3" }

    const merged = mergeLatestMessagePage(loaded, "m-1", page)

    expect(ids(merged.messages)).toEqual(["m-1", "m-2", "m-3", "m-4", "m-5"])
    expect(merged.nextCursor).toBe("m-1")
  })

  it("takes the page as it is when it would leave a gap or is the whole history", () => {
    const farAhead = { messages: [message(30), message(31)], nextCursor: "m-30" }
    const wholeHistory = { messages: [message(3), message(4)], nextCursor: null }

    expect(mergeLatestMessagePage(loaded, "m-1", farAhead)).toBe(farAhead)
    expect(mergeLatestMessagePage(loaded, "m-1", wholeHistory)).toBe(wholeHistory)
  })

  it("keeps the address of a shown Telegram photo, so that it is not loaded again", () => {
    const shown = [
      message(1, { mediaType: "image/jpeg", mediaUrl: "tg://acc/photo" }),
      // A stored document has its file name in the address.
      message(2, { mediaType: "application/pdf", mediaUrl: "tg://acc/pdf" }),
    ]
    const page = {
      messages: [
        message(1, { mediaType: "image/jpeg", mediaUrl: "https://cdn.test/photo.jpg" }),
        message(2, { mediaType: "application/pdf", mediaUrl: "https://cdn.test/shartnoma.pdf" }),
      ],
      nextCursor: null,
    }

    const merged = mergeLatestMessagePage(shown, null, page)

    expect(merged.messages.map((item) => item.mediaUrl)).toEqual(["tg://acc/photo", "https://cdn.test/shartnoma.pdf"])
  })
})

describe("keepNewerMessages", () => {
  it("keeps messages that arrived or are being sent while the page was loading", () => {
    const sending = message(2, { id: "temp-1", direction: "out", status: "pending" })
    const page = { messages: [message(2), message(3)], nextCursor: null }

    const merged = keepNewerMessages([message(1), message(2), message(3), sending, message(4)], page)

    expect(ids(merged.messages)).toEqual(["m-2", "m-3", "temp-1", "m-4"])
  })
})
