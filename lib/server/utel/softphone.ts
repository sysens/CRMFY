import { decryptSecret } from "@/lib/server/crypto"
import { prisma } from "@/lib/server/db"

export type UtelSoftphoneConfigResult =
  | {
      enabled: false
      reason: "mapping_not_found" | "account_not_connected" | "sip_credentials_missing"
    }
  | {
      enabled: true
      wsUri: string
      domain: string
      extension: string
      sipUsername: string
      sipPassword: string
      displayName: string
    }

export async function getUtelSoftphoneConfig(input: {
  workspaceId: string
  userId: string
}): Promise<UtelSoftphoneConfigResult> {
  const mapping = await prisma.utelExtensionMapping.findFirst({
    where: {
      workspaceId: input.workspaceId,
      userId: input.userId,
      softphoneEnabled: true,
    },
    include: {
      utelAccount: { select: { domain: true, status: true } },
      user: { select: { name: true, email: true } },
    },
    orderBy: { updatedAt: "desc" },
  })

  if (!mapping) {
    return { enabled: false, reason: "mapping_not_found" }
  }
  if (mapping.utelAccount.status !== "connected") {
    return { enabled: false, reason: "account_not_connected" }
  }
  if (!mapping.sipUsername || !mapping.sipPasswordEncrypted) {
    return { enabled: false, reason: "sip_credentials_missing" }
  }

  return {
    enabled: true,
    wsUri: `wss://${mapping.utelAccount.domain}:8089`,
    domain: mapping.utelAccount.domain,
    extension: mapping.extension,
    sipUsername: mapping.sipUsername,
    sipPassword: decryptSecret(mapping.sipPasswordEncrypted),
    displayName: mapping.user?.name ?? mapping.title ?? mapping.user?.email ?? mapping.extension,
  }
}
