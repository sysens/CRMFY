import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/server/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() } }))

import { conversationErrorResponse } from "@/lib/server/inbox/conversation-error"

const answer = async (error: unknown, fallbackStatus?: number) => {
  const response = conversationErrorResponse(error, fallbackStatus)
  return { status: response.status, error: ((await response.json()) as { error: string }).error }
}

describe("conversationErrorResponse", () => {
  it.each([
    ["Conversation not found", 404, "Chat topilmadi. U o'chirilgan bo'lishi mumkin."],
    ["Deal not found", 404, "Bitim topilmadi. U o'chirilgan bo'lishi mumkin."],
    ["Forbidden", 403, "Bu chatga ruxsatingiz yo'q."],
    ["Forbidden: No access to deal", 403, "Bu bitimga ruxsatingiz yo'q."],
    ["SMS uchun media yuborish qo'llab-quvvatlanmaydi", 400, "SMS uchun media yuborish qo'llab-quvvatlanmaydi"],
  ])("%s -> %i", async (thrown, status, error) => {
    expect(await answer(new Error(thrown))).toEqual({ status, error })
  })

  it("ichki baza xatosining matnini ko'rsatmaydi", async () => {
    const error = Object.assign(new Error("Invalid `prisma.conversation.findFirst()` invocation"), {
      name: "PrismaClientValidationError",
    })
    const { status, error: shown } = await answer(error, 400)
    expect(status).toBe(500)
    expect(shown).not.toContain("prisma")
  })
})
