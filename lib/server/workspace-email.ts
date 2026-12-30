import { isIPv6 } from "node:net"

import nodemailer from "nodemailer"

import { decryptSecret } from "@/lib/server/crypto"
import { prisma } from "@/lib/server/db"
import { logger } from "@/lib/server/logger"
import { assertSafeOutboundUrl, OutboundUrlBlockedError } from "@/lib/server/telephony/ssrf-guard"
import { Provider } from "@/lib/shared/prisma-enums"

export type WorkspaceEmailCredentials = {
  smtpHost: string
  smtpPort: number
  secure: boolean
  fromEmail: string
  fromName: string | null
  replyTo: string | null
}

type WorkspaceEmailSecrets = {
  username: string
  password: string
}

type WorkspaceEmailAccount = {
  id: string
  workspaceId: string
  name: string
  accessTokenEncrypted: string
  status: string
  credentials: {
    smtpHost?: string
    smtpPort?: number
    secure?: boolean
    fromEmail?: string
    fromName?: string | null
    replyTo?: string | null
  } | null
}

export type WorkspaceSendEmailInput = {
  workspaceId: string
  to: string
  subject?: string
  text?: string
  html?: string
}

export type WorkspaceSendEmailResult =
  | { success: true; accountId: string }
  | { success: false; error: string; accountId?: string }

function parseCredentials(account: WorkspaceEmailAccount): WorkspaceEmailCredentials | null {
  const credentials = account.credentials
  if (
    !credentials?.smtpHost ||
    typeof credentials.smtpPort !== "number" ||
    typeof credentials.secure !== "boolean" ||
    !credentials.fromEmail
  ) {
    return null
  }

  return {
    smtpHost: credentials.smtpHost,
    smtpPort: credentials.smtpPort,
    secure: credentials.secure,
    fromEmail: credentials.fromEmail,
    fromName: credentials.fromName ?? null,
    replyTo: credentials.replyTo ?? null,
  }
}

function parseSecrets(account: WorkspaceEmailAccount): WorkspaceEmailSecrets | null {
  try {
    const decrypted = decryptSecret(account.accessTokenEncrypted)
    const parsed = JSON.parse(decrypted) as Partial<WorkspaceEmailSecrets>
    if (!parsed.username || !parsed.password) {
      return null
    }
    return {
      username: parsed.username,
      password: parsed.password,
    }
  } catch {
    return null
  }
}

const SMTP_CONNECT_TIMEOUT_MS = 10_000
/** Silence allowed while a letter is being sent: one dead server must not hold up everybody's automations. */
const SMTP_SEND_TIMEOUT_MS = 30_000

function smtpTransportOptions(
  server: Pick<WorkspaceEmailCredentials, "smtpHost" | "smtpPort" | "secure">,
  secrets: WorkspaceEmailSecrets
) {
  return {
    host: server.smtpHost,
    port: server.smtpPort,
    secure: server.secure,
    // Without SSL the password goes out only after the connection is encrypted with STARTTLS.
    requireTLS: !server.secure,
    dnsTimeout: SMTP_CONNECT_TIMEOUT_MS,
    connectionTimeout: SMTP_CONNECT_TIMEOUT_MS,
    greetingTimeout: SMTP_CONNECT_TIMEOUT_MS,
    socketTimeout: SMTP_SEND_TIMEOUT_MS,
    auth: {
      user: secrets.username,
      pass: secrets.password,
    },
  }
}

const SMTP_UNREACHABLE = "SMTP serverga ulanib bo'lmadi. Host, port va SSL/TLS sozlamasini tekshiring."
const SMTP_NOT_ENCRYPTED =
  "Bu port shifrlangan ulanishni qo'llamaydi, parol ochiq ketib qolardi. SSL/TLS'ni yoqib, 465-portni kiriting."
const SMTP_INTERNAL_HOST =
  "Bu SMTP host lokal yoki ichki tarmoq manzili, bunday manzillarga ruxsat berilmaydi. Internetdagi SMTP server nomini kiriting, masalan: smtp.gmail.com"

/** Host ixtiyoriy kiritiladi: server ichki tarmoqdagi manzilga ulanmasin. Rad etish sababini yoki null qaytaradi. */
async function smtpHostProblem(host: string): Promise<string | null> {
  return assertSafeOutboundUrl(`http://${isIPv6(host) ? `[${host}]` : host}`).then(
    () => null,
    (error: unknown) =>
      error instanceof OutboundUrlBlockedError && ["blocked_hostname", "blocked_ip"].includes(error.reason)
        ? SMTP_INTERNAL_HOST
        : SMTP_UNREACHABLE
  )
}

/** Saqlashdan oldingi tekshiruv: SMTP serverga ulanib, login qiladi. Xato matnini yoki null qaytaradi. */
export async function checkSmtpAccount(
  server: Pick<WorkspaceEmailCredentials, "smtpHost" | "smtpPort" | "secure">,
  secrets: WorkspaceEmailSecrets
): Promise<string | null> {
  const hostProblem = await smtpHostProblem(server.smtpHost)
  if (hostProblem) return hostProblem

  const transporter = nodemailer.createTransport({
    ...smtpTransportOptions(server, secrets),
    socketTimeout: SMTP_CONNECT_TIMEOUT_MS,
  })
  try {
    await transporter.verify()
    return null
  } catch (error) {
    const code = (error as { code?: string }).code
    logger.warn({ code }, "[workspace-email] smtp check failed")
    // Server javobi mijozga qaytarilmaydi: host ixtiyoriy, u orqali ichki tarmoqni tekshirib bo'lmasin.
    if (code === "EAUTH") {
      return "SMTP username yoki parol noto'g'ri. Gmail kabi xizmatlarda app password kerak bo'ladi."
    }
    return code === "ETLS" && !server.secure ? SMTP_NOT_ENCRYPTED : SMTP_UNREACHABLE
  } finally {
    transporter.close()
  }
}

export async function getActiveWorkspaceEmailAccount(workspaceId: string): Promise<WorkspaceEmailAccount | null> {
  const account = await prisma.channelAccount.findFirst({
    where: {
      workspaceId,
      provider: Provider.email,
      status: "active",
    },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      workspaceId: true,
      name: true,
      accessTokenEncrypted: true,
      status: true,
      credentials: true,
    },
  })

  return account as WorkspaceEmailAccount | null
}

export async function sendWorkspaceEmail(input: WorkspaceSendEmailInput): Promise<WorkspaceSendEmailResult> {
  const account = await getActiveWorkspaceEmailAccount(input.workspaceId)
  if (!account) {
    return { success: false, error: "Workspace email integration is not configured" }
  }

  const credentials = parseCredentials(account)
  const secrets = parseSecrets(account)
  if (!credentials || !secrets) {
    return { success: false, error: "Workspace email integration is invalid", accountId: account.id }
  }
  // Ulangandan keyin DNS yozuvi ichki manzilga o'zgartirilgan bo'lishi mumkin
  const hostProblem = await smtpHostProblem(credentials.smtpHost)
  if (hostProblem) {
    return { success: false, error: hostProblem, accountId: account.id }
  }

  const transporter = nodemailer.createTransport(smtpTransportOptions(credentials, secrets))

  try {
    await transporter.sendMail({
      from: credentials.fromName
        ? { name: credentials.fromName, address: credentials.fromEmail }
        : credentials.fromEmail,
      to: input.to,
      subject: input.subject ?? "",
      text: input.text,
      html: input.html ?? input.text ?? "",
      replyTo: credentials.replyTo ?? undefined,
    })
    return { success: true, accountId: account.id }
  } catch (error) {
    if ((error as { code?: string }).code === "ETLS" && !credentials.secure) {
      return { success: false, accountId: account.id, error: SMTP_NOT_ENCRYPTED }
    }
    return {
      success: false,
      accountId: account.id,
      error: error instanceof Error ? error.message : "Workspace email send failed",
    }
  }
}
