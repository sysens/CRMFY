import nodemailer from "nodemailer"

import { decryptSecret } from "@/lib/server/crypto"
import { prisma } from "@/lib/server/db"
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

function formatFromAddress(credentials: WorkspaceEmailCredentials): string {
  if (!credentials.fromName) {
    return credentials.fromEmail
  }
  return `"${credentials.fromName.replaceAll('"', '\\"')}" <${credentials.fromEmail}>`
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

  const transporter = nodemailer.createTransport({
    host: credentials.smtpHost,
    port: credentials.smtpPort,
    secure: credentials.secure,
    auth: {
      user: secrets.username,
      pass: secrets.password,
    },
  })

  try {
    await transporter.sendMail({
      from: formatFromAddress(credentials),
      to: input.to,
      subject: input.subject ?? "",
      text: input.text ?? input.html ?? "",
      html: input.html ?? input.text ?? "",
      replyTo: credentials.replyTo ?? undefined,
    })
    return { success: true, accountId: account.id }
  } catch (error) {
    return {
      success: false,
      accountId: account.id,
      error: error instanceof Error ? error.message : "Workspace email send failed",
    }
  }
}
