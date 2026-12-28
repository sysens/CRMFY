import { Prisma } from "@prisma/client"

import { prisma } from "./db"
import {
  ensureCustomRole as ensureCustomRoleCore,
  ensureWorkspaceAdminRole as ensureWorkspaceAdminRoleCore,
  ensureWorkspaceDefaultRoles as ensureWorkspaceDefaultRolesCore,
  findCustomRoleByName as findCustomRoleByNameCore,
  type CustomRoleDbClient,
} from "./custom-roles-core"
import { isWorkspaceModuleEnabled } from "./workspace-settings"
import { WORKSPACE_MODULE_KEYS, type WorkspaceModuleKey } from "@/lib/shared/workspace-modules"

export {
  ROLE_ACTIONS,
  ROLE_RESOURCES,
  ROLE_POLICY_MESSAGES,
  evaluateMemberRemoval,
  evaluateMemberRoleChange,
  evaluateRoleEdit,
  isAdminRoleName,
  isLegacyReservedRoleName,
  type RoleAction,
  type RolePolicyDecision,
  type RoleResource,
} from "./custom-roles-core"

type DbClient = Prisma.TransactionClient | typeof prisma

export async function findCustomRoleByName(
  workspaceId: string,
  name: string,
  db: DbClient = prisma
) {
  return findCustomRoleByNameCore(workspaceId, name, db as CustomRoleDbClient)
}

export async function ensureCustomRole(
  workspaceId: string,
  params: {
    name: string
    description?: string | null
    isDefault?: boolean
    template?: "admin" | "view" | "empty"
  },
  db: DbClient = prisma
) {
  return ensureCustomRoleCore(workspaceId, params, db as CustomRoleDbClient)
}

export async function ensureWorkspaceAdminRole(
  workspaceId: string,
  db: DbClient = prisma
) {
  return ensureWorkspaceAdminRoleCore(workspaceId, db as CustomRoleDbClient)
}

async function resolveEnabledModules(workspaceId: string): Promise<ReadonlySet<WorkspaceModuleKey>> {
  const enabled = new Set<WorkspaceModuleKey>()
  for (const moduleKey of WORKSPACE_MODULE_KEYS) {
    if (await isWorkspaceModuleEnabled(workspaceId, moduleKey)) {
      enabled.add(moduleKey)
    }
  }
  return enabled
}

/**
 * Admin rolini va default presetlarni ta'minlaydi (faqat yetishmayotganlarini yaratadi).
 * Sohaga xos presetlar (masalan "Hujjatchi") faqat tegishli modul yoqilgan bo'lsa yaratiladi.
 */
export async function ensureWorkspaceDefaultRoles(
  workspaceId: string,
  db: DbClient = prisma
) {
  const enabledModules = await resolveEnabledModules(workspaceId)
  return ensureWorkspaceDefaultRolesCore(workspaceId, db as CustomRoleDbClient, { enabledModules })
}
