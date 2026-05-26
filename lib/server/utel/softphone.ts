import { decryptSecret } from "@/lib/server/crypto"
import { prisma } from "@/lib/server/db"
import { Role } from "@/lib/shared/workspace-role"
import { canUseUtelSoftphone } from "./extension-access"

export type UtelSoftphoneConfigResult =
  | {
      enabled: false
      reason:
        | "not_operator"
        | "mapping_not_found"
        | "admin_mapping_not_found"
        | "account_not_connected"
        | "sip_credentials_missing"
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
  const [workspace, member, mapping] = await Promise.all([
    prisma.workspace.findUnique({
      where: { id: input.workspaceId },
      select: { leadDistributionRoleName: true },
    }),
    prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId: input.workspaceId,
          userId: input.userId,
        },
      },
      select: {
        role: true,
        customRole: { select: { name: true } },
      },
    }),
    prisma.utelExtensionMapping.findFirst({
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
    }),
  ])

  if (!member || !canUseUtelSoftphone(member, workspace)) {
    return { enabled: false, reason: "not_operator" }
  }

  if (!mapping) {
    return {
      enabled: false,
      reason: member.role === Role.admin ? "admin_mapping_not_found" : "mapping_not_found",
    }
  }
  if (mapping.utelAccount.status !== "connected") {
    return { enabled: false, reason: "account_not_connected" }
  }
  if (!mapping.sipUsername || !mapping.sipPasswordEncrypted) {
    return { enabled: false, reason: "sip_credentials_missing" }
  }

  return {
    enabled: true,
    wsUri: `wss://${mapping.utelAccount.domain}:8089/ws`,
    domain: mapping.utelAccount.domain,
    extension: mapping.extension,
    sipUsername: mapping.sipUsername,
    sipPassword: decryptSecret(mapping.sipPasswordEncrypted),
    displayName: mapping.user?.name ?? mapping.title ?? mapping.user?.email ?? mapping.extension,
  }
}
