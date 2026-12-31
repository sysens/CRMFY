const EMAIL_MESSAGES: ReadonlySet<string> = new Set([
  "No recipient email provided",
  "Workspace email integration is invalid",
  "Workspace email integration is not configured",
])

/** Sababi tarixga o'z hodisasi bilan yozib bo'lingan xato: "automation.failed" yozuvi uni takrorlamasin. */
export class ReportedActionError extends Error {}

/**
 * Bitim va lid tarixiga faqat ma'lum sabab kodi yoziladi; Prisma yoki provayderning xom matni logda qoladi.
 * "employee_sms_failed:Ali: ..." kabi xatodan kodning o'zi olinadi.
 */
export function toTimelineReason(error: string, fallback = "internal_error"): string {
  if (EMAIL_MESSAGES.has(error)) return error
  return /^([a-z][a-z0-9]*(?:_[a-z0-9]+)+)(?::|$)/.exec(error)?.[1] ?? fallback
}
