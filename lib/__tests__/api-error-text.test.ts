import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/server/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() } }))

import { NextResponse } from "next/server"

import { forbidden, localizeErrorResponse, notFound } from "@/lib/server/responses"
import { apiErrorText } from "@/lib/shared/api-error-text"

const GENERIC_INPUT = "So'rov noto'g'ri yoki to'liq emas. Sahifani yangilab, qayta urinib ko'ring."

describe("apiErrorText", () => {
  it.each([
    ["Invalid body", 400, "Maydonlar noto'g'ri to'ldirilgan."],
    ["Stage not found", 404, "Tanlangan bosqich topilmadi. Sahifani yangilab, qayta urinib ko'ring."],
    ["Missing permission: inbox:create", 403, "Sizda xabarlar bo'limini yaratish huquqi yo'q."],
    ["Forbidden: Missing permission deals:export", 403, "Sizda bitimlar bo'limini eksport qilish huquqi yo'q."],
    ["Unauthorized", 401, "Sessiya muddati tugadi, qayta kiring"],
    ["Too many requests", 429, "So'rovlar soni oshib ketdi. Birozdan keyin qayta urinib ko'ring."],
    ["Internal server error", 500, "Server xatosi"],
    // Ro'yxatda alohida yozilmagan sabablar
    ["Access request not found", 404, "Ma'lumot topilmadi. U o'chirilgan bo'lishi mumkin."],
    ["Application ID required", 400, GENERIC_INPUT],
    ["name cannot be empty", 400, GENERIC_INPUT],
    ["Failed to move stage", 400, "Amalni bajarib bo'lmadi. Birozdan keyin qayta urinib ko'ring."],
    ["Invalid or expired state", 400, "Ulanish vaqti tugagan. Ulanishni boshidan boshlang."],
  ])("%s (%i) -> %s", (message, status, shown) => {
    expect(apiErrorText(message, status)).toBe(shown)
  })

  it.each([
    ["Telegram akkaunt topilmadi", 404],
    ["Siz kontaktni boshqa xodimga biriktira olmaysiz", 403],
    ["\"Pasport\" maydoni majburiy", 400],
    ["invalid_or_expired_token", 400],
    ["blocked_ip", 400],
  ])("%s o'zgarishsiz qoladi", (message, status) => {
    expect(apiErrorText(message, status)).toBe(message)
  })

  // Brauzer 403 matnida "csrf" so'zini topsa, tokenni yangilab so'rovni takrorlaydi
  it("CSRF belgisini matnda saqlaydi", () => {
    expect(apiErrorText("Invalid CSRF token", 403)).toMatch(/csrf/i)
  })
})

describe("server javoblari", () => {
  it("umumiy yordamchilar o'zbekcha matn va ruxsat kodini qaytaradi", async () => {
    expect(await forbidden("Missing permission: settings:edit").json()).toEqual({
      error: "Sizda sozlamalar bo'limini tahrirlash huquqi yo'q.",
      code: "FORBIDDEN",
      permission: "settings:edit",
    })
    expect(await notFound("Pipeline not found").json()).toMatchObject({ code: "NOT_FOUND", error: expect.stringMatching(/^Voronka topilmadi/) })
  })

  it("route o'zi yozgan xatoni almashtiradi, status, sarlavha va qolgan maydonlarni saqlaydi", async () => {
    const response = await localizeErrorResponse(
      NextResponse.json({ error: "Invalid body", issues: { fieldErrors: {} } }, { status: 400, headers: { "Retry-After": "5" } })
    )
    expect([response.status, response.headers.get("retry-after")]).toEqual([400, "5"])
    expect(await response.json()).toEqual({ error: "Maydonlar noto'g'ri to'ldirilgan.", issues: { fieldErrors: {} } })
  })

  it("muvaffaqiyatli va JSON bo'lmagan javobga tegmaydi", async () => {
    const ok = NextResponse.json({ error: "Not found" })
    const file = new NextResponse("Not found", { status: 404 })
    expect(await localizeErrorResponse(ok)).toBe(ok)
    expect(await localizeErrorResponse(file)).toBe(file)
  })
})
