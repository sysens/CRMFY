import nodemailer from "nodemailer"

export type SendEmailInput = {
  to: string
  subject?: string
  text?: string
  html?: string
}

export type SendEmailResult = { success: true } | { success: false; error: string }

function getSmtpConfig() {
  const host = process.env.SMTP_HOST
  const port = Number(process.env.SMTP_PORT || 587)
  const user = process.env.SMTP_USER
  const pass = process.env.SMTP_PASS
  const from = process.env.SMTP_FROM

  return {
    host,
    port: Number.isFinite(port) ? port : 587,
    user,
    pass,
    from,
  }
}

let cachedTransport: nodemailer.Transporter | null = null

function ensureTransport() {
  if (cachedTransport) return cachedTransport

  const { host, port, user, pass } = getSmtpConfig()

  cachedTransport = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: user ? { user, pass: pass || undefined } : undefined,
  })

  return cachedTransport
}

export function hasSmtpConfig() {
  const { host, from } = getSmtpConfig()
  return Boolean(host && from)
}

export async function sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
  const { host, from } = getSmtpConfig()
  if (!host || !from) {
    return { success: false, error: "SMTP not configured; set SMTP_HOST and SMTP_FROM" }
  }

  try {
    const transporter = ensureTransport()
    await transporter.sendMail({
      from,
      to: input.to,
      subject: input.subject || "",
      text: input.text ?? input.html ?? "",
      html: input.html,
    })

    return { success: true }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unknown error"
    return { success: false, error: message || "Email send failed" }
  }
}
