import { Resend } from "resend"

export type SendEmailInput = {
  to: string
  subject?: string
  text?: string
  html?: string
}

export type SendEmailResult = { success: true } | { success: false; error: string }

function getResendConfig() {
  const apiKey = process.env.RESEND_API_KEY
  const from = process.env.RESEND_FROM
  return { apiKey, from }
}

/** Foydalanuvchi so'rovi ham shu javobni kutadi */
const SEND_TIMEOUT_MS = 15_000

let cachedResend: Resend | null = null

function getResendClient(): Resend | null {
  if (cachedResend) return cachedResend
  const { apiKey } = getResendConfig()
  if (!apiKey) return null
  cachedResend = new Resend(apiKey)
  return cachedResend
}

export function hasResendConfig() {
  const { apiKey, from } = getResendConfig()
  return Boolean(apiKey && from)
}

export async function sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
  const { from } = getResendConfig()
  const client = getResendClient()
  if (!from || !client) {
    return { success: false, error: "Resend not configured; set RESEND_API_KEY and RESEND_FROM" }
  }

  try {
    const { error } = await client.emails.send(
      {
        from,
        to: input.to,
        subject: input.subject ?? "",
        html: input.html ?? input.text ?? "",
        // Berilmasa Resend uni HTML'dan o'zi yasaydi
        text: input.text,
      },
      { signal: AbortSignal.timeout(SEND_TIMEOUT_MS) }
    )
    if (error) {
      return { success: false, error: error.message ?? "Resend send failed" }
    }
    return { success: true }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unknown error"
    return { success: false, error: message || "Email send failed" }
  }
}
