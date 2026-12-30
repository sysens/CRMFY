"use client"

import { formatUzDate } from "@/lib/shared/uz-date"

export function formatStageEnteredTime(value?: Date | string | null): string | null {
  if (!value) {
    return null
  }

  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) {
    return null
  }

  // Soat faqat bugungi karta uchun ma'noli: eskisida qachondan beri turgani ko'rinishi kerak
  if (date.toDateString() !== new Date().toDateString()) {
    return formatUzDate(date, { year: true })
  }

  return date.toLocaleTimeString("uz-UZ", {
    hour: "2-digit",
    minute: "2-digit",
  })
}
