import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import "@testing-library/jest-dom"

import { MessageBubble } from "@/components/inbox/MessageBubble"
import type { Message } from "@/lib/types/inbox"

// jsdom'da scrollIntoView yo'q.
Element.prototype.scrollIntoView ??= vi.fn()

afterEach(cleanup)

describe("MessageBubble menyusi", () => {
  const open = (message: Partial<Message>, target = "Salom") => {
    render(
      <MessageBubble
        message={{ id: "m-1", direction: "in", text: "", status: "sent", createdAt: new Date().toISOString(), ...message } as Message}
        onEdit={vi.fn()}
        onResend={vi.fn()}
      />
    )
    fireEvent.contextMenu(screen.getByText(target))
    return screen.getAllByRole("menuitem").map(({ textContent }) => textContent?.trim())
  }

  it("faqat shu xabarda ishlaydigan amallarni ko'rsatadi", async () => {
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } })
    expect(open({ text: "Salom" })).toEqual(["Nusxa olish"])
    await act(async () => fireEvent.click(screen.getByRole("menuitem", { name: "Nusxa olish" })))
    expect(writeText).toHaveBeenCalledWith("Salom")

    cleanup()
    expect(open({ text: "Salom", direction: "out" })).toEqual(["Nusxa olish", "Tahrirlash"])
    fireEvent.click(screen.getByRole("menuitem", { name: "Tahrirlash" }))
    expect(screen.getByRole("textbox", { name: "Xabarni tahrirlash" })).toHaveValue("Salom")

    cleanup()
    expect(open({ text: "Salom", direction: "out", status: "failed" })).toEqual(["Nusxa olish", "Qayta yuborish"])
  })

  it("faylni o'z nomi bilan yuklab beradi", () => {
    expect(open({ mediaType: "document", mediaUrl: "tg://acc/telegram/document_1_hisobot.pdf" }, "hisobot.pdf")).toEqual(["Yuklab olish"])
    expect(screen.getByRole("menuitem", { name: "Yuklab olish" })).toHaveAttribute("download", "hisobot.pdf")
  })
})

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
    const map = screen.getByRole("link", { name: "Joylashuvni xaritada ochish" })
    expect(map).toHaveAttribute("href", "https://www.google.com/maps?q=41.3,69.2")
    expect(map.querySelectorAll('img[src^="https://tile.openstreetmap.org/16/"]').length).toBeGreaterThanOrEqual(4)
  })

  it("jonli joylashuvda qolgan vaqtni, tugaganida esa tugaganini aytadi", () => {
    const now = Math.floor(Date.now() / 1000)
    const link = "Jonli joylashuv: https://www.google.com/maps?q=41.3,69.2"
    bubble(`${link}#live=${now + 14 * 60}&at=${now - 5}`)
    expect(screen.getByText("hozirgina yangilandi")).toBeInTheDocument()
    expect(screen.getByRole("timer")).toHaveTextContent("14")

    cleanup()
    bubble(`${link}#live=${now - 60}&at=${now - 90}`)
    expect(screen.getByText("tugagan")).toBeInTheDocument()

    cleanup()
    bubble(link)
    expect(screen.getByText("tugagan")).toBeInTheDocument()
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

describe("MessageBubble tahrirlash", () => {
  const show = (extra: Partial<Message> = {}, onEdit = vi.fn(async (_id: string, _text: string) => true)) => {
    const createdAt = new Date().toISOString()
    render(
      <MessageBubble
        message={{ id: "m-1", direction: "out", text: "ancha", status: "sent", createdAt, ...extra } as Message}
        onEdit={onEdit}
      />
    )
    return onEdit
  }
  const startEdit = (text: string) => {
    fireEvent.click(screen.getByRole("button", { name: "Tahrirlash" }))
    fireEvent.change(screen.getByRole("textbox"), { target: { value: text } })
  }

  it("yangi matnni saqlaydi va maydonni yopadi", async () => {
    const onEdit = show()
    startEdit("  qancha ")
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" })

    expect(onEdit).toHaveBeenCalledWith("m-1", "qancha")
    await waitFor(() => expect(screen.queryByRole("textbox")).toBeNull())
  })

  it("saqlanmasa yozilgan matn yo'qolmaydi", async () => {
    show({}, vi.fn(async () => false))
    startEdit("qancha")
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Saqlash" })))

    expect(screen.getByRole("textbox")).toHaveValue("qancha")
  })

  it.each([
    ["bekor qilinsa", "qancha", "Bekor qilish"],
    ["matn o'zgarmasa", "ancha", "Saqlash"],
  ])("%s so'rov yubormaydi", async (_label, text, button) => {
    const onEdit = show()
    startEdit(text)
    await act(async () => fireEvent.click(screen.getByRole("button", { name: button })))

    expect(onEdit).not.toHaveBeenCalled()
    expect(screen.getByText("ancha")).toBeInTheDocument()
  })

  it.each<[string, Partial<Message>]>([
    ["mijoz xabari", { direction: "in" }],
    ["hali yuborilmagan xabar", { status: "pending" }],
    ["qo'ng'iroq", { callType: "outgoing" }],
    ["48 soatdan oshgan xabar", { createdAt: new Date(Date.now() - 49 * 3_600_000).toISOString() }],
    ["matnsiz fayl", { text: "", mediaUrl: "https://cdn.test/fayl.pdf", mediaType: "application/pdf" }],
  ])("tugma chiqmaydi: %s", (_label, extra) => {
    show(extra)
    expect(screen.queryByRole("button", { name: "Tahrirlash" })).toBeNull()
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

describe("MessageBubble rasm va video", () => {
  const show = (message: Partial<Message> & { items?: Message[] }) =>
    render(
      <MessageBubble
        message={{ id: "m-1", direction: "in", text: "", status: "sent", createdAt: "2026-01-01T00:00:00.000Z", ...message } as Message}
      />
    )
  const photo = (id: string) =>
    ({ id, direction: "in", text: "", status: "sent", createdAt: "2026-01-01T00:00:00.000Z", mediaUrl: `https://cdn.test/${id}.jpg`, mediaType: "image/jpeg" }) as Message

  const load = (image: HTMLElement, naturalWidth: number, naturalHeight: number) => {
    Object.defineProperties(image, { naturalWidth: { value: naturalWidth }, naturalHeight: { value: naturalHeight } })
    fireEvent.load(image)
  }
  // jsdom o'lcham hisoblamaydi: joy ajratadigan uslublarning o'zi tekshiriladi
  const box = () => screen.getAllByAltText("Media")[0].closest<HTMLElement>("[style*=aspect-ratio]")!.style

  it("rasm yuklanishidan oldin ham joy egallaydi, keyin o'z shaklini oladi", async () => {
    show({ ...photo("wide"), mediaUrl: "/api/media/storage?key=wide.jpg" })
    expect([box().width, box().aspectRatio]).toEqual(["400px", "400 / 400"])
    load(screen.getByAltText("Media"), 1280, 960)
    await waitFor(() => expect([box().width, box().aspectRatio]).toEqual(["420px", "420 / 315"]))
    cleanup()

    show({ ...photo("s"), mediaUrl: "https://cdn.test/s.webp", mediaType: "sticker" })
    expect(screen.getByAltText("Media").closest("button")!.parentElement).toHaveClass("size-50")
  })

  it("albomdagi hamma rasm va videoni ko'rsatadi", () => {
    const video = { ...photo("clip"), mediaUrl: "https://cdn.test/clip.mp4", mediaType: "video/mp4" }
    show({ ...photo("p0"), items: [...Array.from({ length: 6 }, (_, i) => photo(`p${i}`)), video] })
    expect(screen.getAllByRole("button", { name: "Rasmni ochish" })).toHaveLength(6)
    expect(screen.getAllByRole("button", { name: "Videoni ochish" })).toHaveLength(1)
    expect(box().width).toBe("420px")
  })

  it("yuklanmagan rasmni qayta yuklaydi", () => {
    show({ ...photo("broken"), mediaUrl: "/api/media/storage?key=broken.jpg" })
    fireEvent.error(screen.getByAltText("Media"))
    fireEvent.click(screen.getByRole("button", { name: "Mediani qayta yuklash" }))
    expect(screen.getByAltText("Media").getAttribute("src")).toContain("&retry=1")
  })

  it("dumaloq video tugmasi videoning haqiqiy holatini ko'rsatadi", () => {
    const { container } = show({ mediaUrl: "https://cdn.test/v.mp4", mediaType: "video_note" })
    const video = container.querySelector("video")!
    expect(screen.getByRole("button", { name: "Ko'rish" })).toBeInTheDocument()

    fireEvent.play(video)
    expect(screen.getByRole("button", { name: "Pauza" })).toBeInTheDocument()
    fireEvent.pause(video)
    expect(screen.getByRole("button", { name: "Ko'rish" })).toBeInTheDocument()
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
