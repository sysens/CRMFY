import { Prisma } from "@prisma/client"

import { prisma } from "@/lib/server/db"

/**
 * Credential JSON keys that may hold secrets. They are wiped on disconnect; non-secret
 * identifiers (integrationType, phoneNumberId, zernioAccountId, ...) are kept so the same
 * external account can be matched and the row reused on reconnect.
 */
const SECRET_CREDENTIAL_KEY_PATTERN =
  /(token|secret|api[_-]?key|password|passcode|session|cookie|credential|private|refresh)/i

export function stripSecretCredentials(
  credentials: Prisma.JsonValue | null | undefined
): Prisma.InputJsonValue | typeof Prisma.DbNull {
  if (!credentials || typeof credentials !== "object" || Array.isArray(credentials)) {
    return Prisma.DbNull
  }

  const sanitized: Record<string, Prisma.InputJsonValue | null> = {}
  for (const [key, value] of Object.entries(credentials as Record<string, Prisma.JsonValue>)) {
    if (SECRET_CREDENTIAL_KEY_PATTERN.test(key)) continue
    if (value !== null && typeof value === "object") {
      // Nested objects may carry tokens; keep only primitives at the top level.
      continue
    }
    sanitized[key] = value
  }

  return sanitized as Prisma.InputJsonValue
}

/**
 * Soft-disconnects an integration: the ChannelAccount row is kept (conversations, messages
 * and calls reference it and must survive), tokens are cleared and the status becomes
 * "disconnected". Connect flows reuse this row for the same external account and clear
 * disconnectedAt again.
 */
export async function softDisconnectChannelAccount(
  params: { workspaceId: string; channelAccountId: string },
  db: Prisma.TransactionClient = prisma
): Promise<boolean> {
  const account = await db.channelAccount.findFirst({
    where: { id: params.channelAccountId, workspaceId: params.workspaceId },
    select: { id: true, credentials: true },
  })
  if (!account) return false

  await db.channelAccount.update({
    where: { id: account.id },
    data: {
      status: "disconnected",
      disconnectedAt: new Date(),
      accessTokenEncrypted: "",
      credentials: stripSecretCredentials(account.credentials),
    },
  })
  return true
}
