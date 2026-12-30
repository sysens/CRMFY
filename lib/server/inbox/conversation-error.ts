import { NextResponse } from "next/server"

import { handleApiError } from "@/lib/server/responses"
import { apiErrorText } from "@/lib/shared/api-error-text"

export const INVALID_CONVERSATION_INPUT = "Maydonlar noto'g'ri to'ldirilgan."

/** Suhbat xizmatlari tashlaydigan inglizcha sabablarning operatorga ko'rinadigan matni */
export function conversationErrorText(message: string): string {
  return message === "Forbidden" ? "Bu chatga ruxsatingiz yo'q." : apiErrorText(message)
}

/** `fallbackStatus` ruxsat va "topilmadi"dan boshqa sabablar uchun */
export function conversationErrorResponse(error: unknown, fallbackStatus = 400): NextResponse {
  // Prisma matni so'rov tafsilotlarini ochib qo'yadi, uni umumiy ishlovchi almashtiradi
  if (!(error instanceof Error) || error.name.startsWith("PrismaClient")) return handleApiError(error, "inbox")

  const { message } = error
  const status = /^(Forbidden|Missing permission:)/.test(message)
    ? 403
    : message.endsWith("not found")
      ? 404
      : fallbackStatus
  return NextResponse.json({ error: conversationErrorText(message) }, { status })
}
