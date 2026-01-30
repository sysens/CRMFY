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
  const secureEnv = process.env.SMTP_SECURE
  const requireTls = process.env.SMTP_REQUIRE_TLS === "true"
  const rejectUnauthorized = process.env.SMTP_TLS_REJECT_UNAUTHORIZED !== "false"
  const connectionTimeoutMs = Number(process.env.SMTP_CONNECTION_TIMEOUT_MS || 10000)
  const greetingTimeoutMs = Number(process.env.SMTP_GREETING_TIMEOUT_MS || 10000)
  const socketTimeoutMs = Number(process.env.SMTP_SOCKET_TIMEOUT_MS || 20000)

  return {
    host,
    port: Number.isFinite(port) ? port : 587,
    user,
    pass,
    from,
    secure: secureEnv ? secureEnv === "true" : port === 465,
    requireTls,
    rejectUnauthorized,
    connectionTimeoutMs,
    greetingTimeoutMs,
    socketTimeoutMs,
  }
}

let cachedTransport: nodemailer.Transporter | null = null

function ensureTransport() {
  if (cachedTransport) return cachedTransport

  const {
    host,
    port,
    user,
    pass,
    secure,
    requireTls,
    rejectUnauthorized,
    connectionTimeoutMs,
    greetingTimeoutMs,
    socketTimeoutMs,
  } = getSmtpConfig()

  cachedTransport = nodemailer.createTransport({
    host,
    port,
    secure,
    auth: user ? { user, pass: pass || undefined } : undefined,
    requireTLS: requireTls,
    connectionTimeout: connectionTimeoutMs,
    greetingTimeout: greetingTimeoutMs,
    socketTimeout: socketTimeoutMs,
    tls: {
      servername: host,
      rejectUnauthorized,
    },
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
