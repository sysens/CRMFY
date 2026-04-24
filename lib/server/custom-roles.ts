import { Prisma } from "@prisma/client"

import { prisma } from "./db"
import {
  ensureCustomRole as ensureCustomRoleCore,
  ensureWorkspaceAdminRole as ensureWorkspaceAdminRoleCore,
  ensureWorkspaceDefaultRoles as ensureWorkspaceDefaultRolesCore,
  findCustomRoleByName as findCustomRoleByNameCore,
  type CustomRoleDbClient,
} from "./custom-roles-core"

export { ROLE_ACTIONS, ROLE_RESOURCES } from "./custom-roles-core"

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

export async function ensureWorkspaceDefaultRoles(
  workspaceId: string,
  db: DbClient = prisma
) {
  return ensureWorkspaceDefaultRolesCore(workspaceId, db as CustomRoleDbClient)
}
