import { afterEach, describe, expect, it } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import "@testing-library/jest-dom"

import { MessageBubble } from "@/components/inbox/MessageBubble"
import type { Message } from "@/lib/types/inbox"

afterEach(cleanup)

describe("MessageBubble joylashuv", () => {
  const bubble = (text: string) =>
    render(
      <MessageBubble
        message={{ id: "m-1", direction: "in", text, status: "sent", createdAt: "2026-01-01T00:00:00.000Z" } as Message}
      />
    )

  it("xarita havolasi yonidagi matnni yashirmaydi", () => {
    bubble("Ertaga soat 10 da kelaman, manzil: https://maps.app.goo.gl/abc123")
    expect(screen.getByText(/Ertaga soat 10 da kelaman/)).toBeInTheDocument()
    expect(screen.getByText("Xaritada ko'rish")).toBeInTheDocument()
  })

  it("faqat havola bo'lsa xaritaning o'zi ko'rinadi", () => {
    bubble("Joylashuv: https://www.google.com/maps?q=41.3,69.2")
    expect(screen.queryByText(/google/)).toBeNull()
    expect(screen.getByText("Xaritada ko'rish")).toBeInTheDocument()
  })

  it("bo'sh joysiz juda uzun matn sahifani qotirmaydi", () => {
    const startedAt = performance.now()
    bubble("a".repeat(60_000))
    expect(performance.now() - startedAt).toBeLessThan(2_000)
    expect(screen.queryByText("Xaritada ko'rish")).toBeNull()
  })
})

describe("MessageBubble yuborilmagan xabar", () => {
  it.each([
    ["failed" as const, 1],
    ["sent" as const, 0],
  ])("sababini ko'rsatadi: %s", (status, count) => {
    render(
      <MessageBubble
        message={{
          id: "m-1",
          direction: "out",
          text: "Salom",
          status,
          failureReason: "Mijoz bloklagan",
          createdAt: "2026-01-01T00:00:00.000Z",
        } as Message}
      />
    )
    expect(screen.queryAllByText(/Mijoz bloklagan/)).toHaveLength(count)
  })
})

describe("MessageBubble qo'ng'iroq", () => {
  it.each([
    ["missed" as const, null],
    ["incoming" as const, "20 s"],
  ])("%s qo'ng'iroq davomiyligi: %s", (callType, duration) => {
    const { container } = render(
      <MessageBubble
        message={{
          id: "m-1",
          direction: "in",
          text: "Qo'ng'iroq",
          callType,
          callDurationSeconds: 20,
          status: "sent",
          createdAt: "2026-01-01T00:00:00.000Z",
        } as Message}
      />
    )
    if (duration) expect(container).toHaveTextContent(duration)
    else expect(container).not.toHaveTextContent("20 s")
  })
})

describe("MessageBubble izohsiz media", () => {
  const bubble = (message: Partial<Message>) =>
    render(
      <MessageBubble
        message={{ id: "m-1", direction: "in", status: "sent", createdAt: "2026-01-01T00:00:00.000Z", ...message } as Message}
      />
    )
  const file = { mediaUrl: "https://cdn.test/ws-1/whatsapp/a.pdf", mediaType: "application/pdf" }

  it("fayl ko'rinib turganda texnik matnni yashiradi", () => {
    bubble({ ...file, text: "[Document]" })
    expect(screen.queryByText("[Document]")).toBeNull()
    expect(screen.getByText("Faylni yuklab olish")).toBeInTheDocument()
  })

  it("izohni va fayli yo'q xabar matnini ko'rsatadi", () => {
    bubble({ ...file, text: "[Document] shartnoma" })
    expect(screen.getByText("[Document] shartnoma")).toBeInTheDocument()
    cleanup()
    bubble({ text: "[Image]" })
    expect(screen.getByText("[Image]")).toBeInTheDocument()
  })
})

describe("MessageBubble fayl nomi", () => {
  it.each([
    [`https://cdn.test/ws-1/telegram/${encodeURIComponent("document_123_Паспорт.pdf")}`, "Паспорт.pdf"],
    ["https://cdn.test/uploads/ws-1/0a1b2c/shartnoma.pdf", "shartnoma.pdf"],
    ["https://cdn.test/ws-1/telegram/document_123", "Fayl"],
  ])("%s", (mediaUrl, name) => {
    render(
      <MessageBubble
        message={{
          id: "m-1",
          direction: "in",
          text: "",
          mediaUrl,
          mediaType: "application/pdf",
          status: "sent",
          createdAt: "2026-01-01T00:00:00.000Z",
        } as Message}
      />
    )
    expect(screen.getByText(name)).toBeInTheDocument()
  })
})
