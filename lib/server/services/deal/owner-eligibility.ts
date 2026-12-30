import type { Prisma } from "@prisma/client"
import { prisma } from "@/lib/server/db"
import { Role } from "@/lib/shared/workspace-role"

/**
 * Lid / bitim mas'uli bo'la oladigan xodimni ROL NOMI bo'yicha emas, RUXSATLAR bo'yicha aniqlaydi.
 *
 * Ilgari faqat "Operator" / "Sotuvchi" / "Sales" nomli rollar ruxsat etilardi — boshqa
 * nomdagi rollari bo'lgan workspace'larda bitimga mas'ul biriktirib bo'lmasdi.
 *
 * Qoida: admin — har doim; boshqa rollar — `<resource>:edit` yoki `<resource>:edit_all`
 * ruxsati bo'lsa. Faqat `view` yetarli emas: mas'ul o'z yozuvini tahrirlay olishi shart.
 */
export type OwnableEntityResource = "leads" | "deals"

const OWNER_ELIGIBLE_ACTIONS = ["edit", "edit_all"] as const

export const OWNER_NOT_IN_WORKSPACE_ERROR = "Owner not in workspace"

export function getOwnerNotEligibleMessage(resource: OwnableEntityResource): string {
  return resource === "leads"
    ? "Tanlangan xodimning roli lidlar bilan ishlashga ruxsat bermaydi"
    : "Tanlangan xodimning roli bitimlar bilan ishlashga ruxsat bermaydi"
}

export class OwnerNotEligibleError extends Error {
  constructor(resource: OwnableEntityResource) {
    super(getOwnerNotEligibleMessage(resource))
    this.name = "OwnerNotEligibleError"
  }
}

export async function canMemberOwnEntity(
  workspaceId: string,
  userId: string,
  resource: OwnableEntityResource
): Promise<boolean> {
  const membership = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
    select: { role: true, customRoleId: true },
  })
  if (!membership) return false
  if (membership.role === Role.admin) return true

  // permissions.ts dagi resolveResourceActionPermission bilan bir xil rol aniqlash
  const customRole = membership.customRoleId
    ? await prisma.customRole.findFirst({
        where: { id: membership.customRoleId, workspaceId },
        select: { id: true },
      })
    : await prisma.customRole.findFirst({
        where: { workspaceId, name: Role.custom },
        select: { id: true },
      })
  if (!customRole) return false

  const allowed = await prisma.permission.findFirst({
    where: {
      workspaceId,
      roleId: customRole.id,
      resource,
      action: { in: [...OWNER_ELIGIBLE_ACTIONS] },
      allowed: true,
    },
    select: { action: true },
  })

  return Boolean(allowed)
}

/** Mas'ul tanlash ro'yxati uchun `canMemberOwnEntity` bilan bir xil qoida (xodimlar filtri ko'rinishida) */
export async function buildEligibleOwnerWhere(
  workspaceId: string,
  resource: OwnableEntityResource
): Promise<Prisma.WorkspaceMemberWhereInput> {
  const permissions = await prisma.permission.findMany({
    where: { workspaceId, resource, action: { in: [...OWNER_ELIGIBLE_ACTIONS] }, allowed: true },
    select: { roleId: true, role: { select: { name: true } } },
  })
  // Roli biriktirilmagan xodimga standart "custom" roli ruxsatlari amal qiladi
  const defaultRoleAllowed = permissions.some((permission) => permission.role.name === Role.custom)

  return {
    OR: [
      { role: Role.admin },
      { customRoleId: { in: permissions.map((permission) => permission.roleId) } },
      ...(defaultRoleAllowed ? [{ customRoleId: null }] : []),
    ],
  }
}

/**
 * Xodim workspace a'zosi va mas'ul bo'la olishini tekshiradi; aks holda xato tashlaydi.
 */
export async function assertMemberCanOwnEntity(
  workspaceId: string,
  userId: string,
  resource: OwnableEntityResource
): Promise<void> {
  const membership = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
    select: { userId: true },
  })
  if (!membership) {
    throw new Error(OWNER_NOT_IN_WORKSPACE_ERROR)
  }
  if (!(await canMemberOwnEntity(workspaceId, userId, resource))) {
    throw new OwnerNotEligibleError(resource)
  }
}
