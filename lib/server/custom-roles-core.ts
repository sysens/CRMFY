import { Prisma, PrismaClient, type CustomRole } from "@prisma/client"
import type { WorkspaceModuleKey } from "@/lib/shared/workspace-modules"

export const ROLE_RESOURCES = [
  "deals",
  "deal_stages",
  "leads",
  "lead_stages",
  "contacts",
  "tasks",
  "inbox",
  "analytics",
  "settings",
  "members",
  "pipelines",
  "automations",
  "applications",
  "universities",
  "reports",
  "workflows",
] as const

export const ROLE_ACTIONS = [
  "view",
  "create",
  "edit",
  "delete",
  "export",
  "view_all",
  "create_all",
  "edit_all",
  "delete_all",
] as const

export type CustomRoleDbClient = Prisma.TransactionClient | PrismaClient
export type RoleResource = (typeof ROLE_RESOURCES)[number]
export type RoleAction = (typeof ROLE_ACTIONS)[number]
type RolePermissionEntry = {
  resource: RoleResource
  action: RoleAction
}

type DefaultWorkspaceRolePreset = {
  name: string
  description: string
  permissions: readonly RolePermissionEntry[]
  /** Sohaga xos preset — faqat shu modul yoqilgan workspace'larda yaratiladi */
  requiredModule?: WorkspaceModuleKey
}

export const ADMIN_ROLE_NAME = "Admin"
export const ADMIN_ROLE_DESCRIPTION = "Tizim administratori: barcha modullar va ruxsatlarni boshqaradi."
export const LEGACY_RESERVED_ROLE_NAMES: ReadonlySet<string> = new Set(["agent", "manager", "member", "custom"])

/** Workspace admin roli (tizim roli) — nomi bo'yicha aniqlanadi, katta-kichik harf farqsiz. */
export function isAdminRoleName(name: string | null | undefined): boolean {
  return (name ?? "").trim().toLowerCase() === "admin"
}

export function isLegacyReservedRoleName(name: string | null | undefined): boolean {
  return LEGACY_RESERVED_ROLE_NAMES.has((name ?? "").trim().toLowerCase())
}

export type RolePolicyDecision =
  | { allowed: true }
  | { allowed: false; status: 400 | 403; reason: string }

export const ROLE_POLICY_MESSAGES = {
  selfRoleChange: "O'zingizning rolingizni o'zgartira olmaysiz",
  selfRemoval: "O'zingizni ish maydonidan olib tashlay olmaysiz",
  adminGrantRequiresAdmin: "Admin rolini faqat workspace administratori bera oladi yoki olib qo'ya oladi",
  adminRemovalRequiresAdmin: "Administratorni faqat workspace administratori olib tashlay oladi",
  adminRoleLocked: "Admin roli tizim roli — uning ruxsatlarini o'zgartirib yoki o'chirib bo'lmaydi",
  legacyRoleLocked: "Bu eski tizim roli, uni tahrirlab bo'lmaydi",
  ownRoleLocked: "O'zingizga biriktirilgan rolni tahrirlay olmaysiz",
} as const

/**
 * A'zoning rolini berish/o'zgartirish siyosati (taklif va PATCH uchun umumiy):
 * - hech kim o'z rolini (jumladan custom rolini) o'zgartira olmaydi;
 * - admin rolini faqat workspace admini bera oladi yoki olib qo'ya oladi.
 */
export function evaluateMemberRoleChange(input: {
  actorIsWorkspaceAdmin: boolean
  isSelf: boolean
  currentRoleIsAdmin: boolean
  nextRoleIsAdmin: boolean
}): RolePolicyDecision {
  if (input.isSelf) {
    return { allowed: false, status: 403, reason: ROLE_POLICY_MESSAGES.selfRoleChange }
  }
  if ((input.nextRoleIsAdmin || input.currentRoleIsAdmin) && !input.actorIsWorkspaceAdmin) {
    return { allowed: false, status: 403, reason: ROLE_POLICY_MESSAGES.adminGrantRequiresAdmin }
  }
  return { allowed: true }
}

export function evaluateMemberRemoval(input: {
  actorIsWorkspaceAdmin: boolean
  isSelf: boolean
  targetIsAdmin: boolean
}): RolePolicyDecision {
  if (input.isSelf) {
    return { allowed: false, status: 403, reason: ROLE_POLICY_MESSAGES.selfRemoval }
  }
  if (input.targetIsAdmin && !input.actorIsWorkspaceAdmin) {
    return { allowed: false, status: 403, reason: ROLE_POLICY_MESSAGES.adminRemovalRequiresAdmin }
  }
  return { allowed: true }
}

/**
 * Rolning o'zini (nomi/tavsifi/ruxsatlari) tahrirlash yoki o'chirish siyosati:
 * - admin roli qulflangan (hamma uchun);
 * - eski (legacy) yashirin rollar tahrirlanmaydi;
 * - admin bo'lmagan foydalanuvchi o'ziga biriktirilgan rolni tahrirlay olmaydi.
 */
export function evaluateRoleEdit(input: {
  roleId: string
  roleName: string
  actorIsWorkspaceAdmin: boolean
  actorEffectiveRoleId: string | null
}): RolePolicyDecision {
  if (isAdminRoleName(input.roleName)) {
    return { allowed: false, status: 400, reason: ROLE_POLICY_MESSAGES.adminRoleLocked }
  }
  if (isLegacyReservedRoleName(input.roleName)) {
    return { allowed: false, status: 400, reason: ROLE_POLICY_MESSAGES.legacyRoleLocked }
  }
  if (!input.actorIsWorkspaceAdmin && input.actorEffectiveRoleId && input.actorEffectiveRoleId === input.roleId) {
    return { allowed: false, status: 403, reason: ROLE_POLICY_MESSAGES.ownRoleLocked }
  }
  return { allowed: true }
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2002"
  )
}

function allow(resource: RoleResource, actions: readonly RoleAction[]): RolePermissionEntry[] {
  return actions.map((action) => ({ resource, action }))
}

const DEFAULT_WORKSPACE_ROLE_PRESETS = [
  {
    name: "Operator",
    description:
      "Call Center operatori uchun: o'ziga biriktirilgan lid, xabar, kontakt va vazifalar bilan ishlaydi.",
    permissions: [
      ...allow("leads", ["view", "create", "edit"]),
      ...allow("lead_stages", ["view"]),
      ...allow("contacts", ["view", "create", "edit"]),
      ...allow("tasks", ["view", "create", "edit"]),
      ...allow("inbox", ["view", "create", "edit"]),
      ...allow("pipelines", ["view"]),
    ],
  },
  {
    name: "Sotuvchi",
    description:
      "Sotuv bo'limi uchun: o'z bitimlarini yuritadi, kontaktlar, xabarlar va vazifalar bilan ishlaydi.",
    permissions: [
      ...allow("deals", ["view", "create", "edit", "export"]),
      ...allow("deal_stages", ["view"]),
      ...allow("contacts", ["view", "create", "edit"]),
      ...allow("tasks", ["view", "create", "edit"]),
      ...allow("inbox", ["view", "create", "edit"]),
      ...allow("pipelines", ["view"]),
      ...allow("analytics", ["view"]),
    ],
  },
  {
    name: "Hujjatchi",
    description:
      "Hujjatlar bo'limi uchun: arizalar, talab qilinadigan hujjatlar va tegishli vazifalarni boshqaradi.",
    requiredModule: "education",
    permissions: [
      ...allow("applications", ["view", "create", "edit"]),
      ...allow("contacts", ["view", "edit"]),
      ...allow("tasks", ["view", "create", "edit"]),
      ...allow("universities", ["view"]),
    ],
  },
  {
    name: "Menejer",
    description:
      "Bo'lim rahbari uchun: jamoa lid, bitim, inbox, vazifa, analitika va sozlamalarini nazorat qiladi.",
    permissions: [
      ...allow("deals", ["view", "create", "edit", "export", "view_all", "edit_all"]),
      ...allow("deal_stages", ["view", "create", "edit"]),
      ...allow("leads", ["view", "create", "edit", "export", "view_all", "edit_all"]),
      ...allow("lead_stages", ["view", "create", "edit"]),
      ...allow("contacts", ["view", "create", "edit", "export", "view_all", "edit_all"]),
      ...allow("tasks", ["view", "create", "edit", "view_all", "edit_all"]),
      ...allow("inbox", ["view", "create", "edit", "view_all", "create_all", "edit_all"]),
      ...allow("analytics", ["view", "export"]),
      ...allow("reports", ["view", "export"]),
      ...allow("pipelines", ["view", "create", "edit"]),
      ...allow("automations", ["view", "create", "edit"]),
      ...allow("workflows", ["view", "create", "edit"]),
      ...allow("members", ["view", "create", "edit"]),
      ...allow("settings", ["view"]),
    ],
  },
] as const satisfies readonly DefaultWorkspaceRolePreset[]

function getTemplatePermissions(template: "admin" | "view" | "empty"): RolePermissionEntry[] {
  if (template === "admin") {
    return ROLE_RESOURCES.flatMap((resource) =>
      ROLE_ACTIONS.map((action) => ({ resource, action }))
    )
  }

  if (template === "view") {
    return ROLE_RESOURCES.map((resource) => ({ resource, action: "view" }))
  }

  return []
}

function permissionKey(entry: RolePermissionEntry): string {
  return `${entry.resource}:${entry.action}`
}

/**
 * Preset rolni FAQAT u hali mavjud bo'lmaganda yaratadi.
 * Mavjud rolning nomi/tavsifi/ruxsatlari hech qachon qayta yozilmaydi —
 * admin qilgan o'zgarishlar saqlanib qoladi. Admin o'chirgan preset qaytarilmaydi (null).
 */
async function ensureRolePreset(
  workspaceId: string,
  preset: DefaultWorkspaceRolePreset,
  db: CustomRoleDbClient
) {
  const existing = await findCustomRoleByName(workspaceId, preset.name, db)
  if (existing) {
    return existing
  }

  const deletedByAdmin = await db.auditLog.findFirst({
    where: {
      workspaceId,
      entityType: "custom_role",
      action: "DELETE",
      payload: { path: ["name"], equals: preset.name },
    },
    select: { id: true },
  })
  if (deletedByAdmin) {
    return null
  }

  let role: CustomRole
  try {
    role = await db.customRole.create({
      data: {
        workspaceId,
        name: preset.name,
        description: preset.description,
        isDefault: false,
      },
    })
  } catch (error) {
    // Parallel so'rov (masalan /api/me/permissions va GET /api/roles) rolni oldinroq yaratgan bo'lishi mumkin.
    if (isUniqueConstraintError(error)) {
      const concurrent = await findCustomRoleByName(workspaceId, preset.name, db)
      if (concurrent) return concurrent
    }
    throw error
  }

  if (preset.permissions.length > 0) {
    await db.permission.createMany({
      data: preset.permissions.map((entry) => ({
        workspaceId,
        roleId: role.id,
        resource: entry.resource,
        action: entry.action,
        allowed: true,
      })),
      skipDuplicates: true,
    })
  }

  return role
}

export async function findCustomRoleByName(
  workspaceId: string,
  name: string,
  db: CustomRoleDbClient
) {
  return db.customRole.findFirst({
    where: {
      workspaceId,
      name: {
        equals: name.trim(),
        mode: "insensitive",
      },
    },
  })
}

export async function ensureCustomRole(
  workspaceId: string,
  params: {
    name: string
    description?: string | null
    isDefault?: boolean
    template?: "admin" | "view" | "empty"
  },
  db: CustomRoleDbClient
) {
  const roleName = params.name.trim()
  if (!roleName) {
    throw new Error("Role name is required")
  }

  const existing = await findCustomRoleByName(workspaceId, roleName, db)
  if (existing) {
    return existing
  }

  const role = await db.customRole.create({
    data: {
      workspaceId,
      name: roleName,
      description: params.description ?? null,
      isDefault: params.isDefault ?? false,
    },
  })

  const template = params.template ?? "empty"
  const allowedEntries = getTemplatePermissions(template)

  if (allowedEntries.length > 0) {
    await db.permission.createMany({
      data: allowedEntries.map((entry) => ({
        workspaceId,
        roleId: role.id,
        resource: entry.resource,
        action: entry.action,
        allowed: true,
      })),
      skipDuplicates: true,
    })
  }

  return role
}

export async function ensureWorkspaceAdminRole(
  workspaceId: string,
  db: CustomRoleDbClient
) {
  const adminRole = await ensureCustomRole(
    workspaceId,
    {
      name: "admin",
      description: "System admin role",
      isDefault: true,
      template: "admin",
    },
    db
  )

  if (
    adminRole.name !== ADMIN_ROLE_NAME ||
    adminRole.description !== ADMIN_ROLE_DESCRIPTION ||
    !adminRole.isDefault
  ) {
    await db.customRole.update({
      where: { id: adminRole.id },
      data: {
        name: ADMIN_ROLE_NAME,
        description: ADMIN_ROLE_DESCRIPTION,
        isDefault: true,
      },
    })
  }

  await db.customRole.updateMany({
    where: {
      workspaceId,
      id: { not: adminRole.id },
      isDefault: true,
    },
    data: {
      isDefault: false,
    },
  })

  // Admin roli qulflangan: barcha ruxsatlar har doim yoqiq bo'lishi kerak.
  // Har chaqiruvda ~150 ta upsert o'rniga faqat yetishmayotgan/o'chirilganlarini tuzatamiz.
  const adminPermissions = getTemplatePermissions("admin")
  const existingPermissions = await db.permission.findMany({
    where: { workspaceId, roleId: adminRole.id },
    select: { resource: true, action: true, allowed: true },
  })
  const existingByKey = new Map(
    existingPermissions.map((entry) => [`${entry.resource}:${entry.action}`, entry.allowed])
  )
  const missingEntries = adminPermissions.filter((entry) => !existingByKey.has(permissionKey(entry)))
  const deniedEntries = adminPermissions.filter((entry) => existingByKey.get(permissionKey(entry)) === false)

  if (missingEntries.length > 0) {
    await db.permission.createMany({
      data: missingEntries.map((entry) => ({
        workspaceId,
        roleId: adminRole.id,
        resource: entry.resource,
        action: entry.action,
        allowed: true,
      })),
      skipDuplicates: true,
    })
  }

  if (deniedEntries.length > 0) {
    await db.permission.updateMany({
      where: {
        workspaceId,
        roleId: adminRole.id,
        OR: deniedEntries.map((entry) => ({ resource: entry.resource, action: entry.action })),
      },
      data: { allowed: true },
    })
  }

  return adminRole
}

export type EnsureWorkspaceDefaultRolesOptions = {
  /**
   * Workspace'da yoqilgan modullar. Berilsa, sohaga xos presetlar (masalan "Hujjatchi")
   * faqat tegishli modul yoqilgan bo'lsa yaratiladi. Berilmasa — barcha presetlar (eski xatti-harakat).
   */
  enabledModules?: ReadonlySet<WorkspaceModuleKey>
}

/**
 * Admin rolini va default preset rollarni ta'minlaydi.
 * Idempotent va "nondestructive": mavjud rollar qayta yozilmaydi, hech narsa o'chirilmaydi.
 */
export async function ensureWorkspaceDefaultRoles(
  workspaceId: string,
  db: CustomRoleDbClient,
  options: EnsureWorkspaceDefaultRolesOptions = {}
) {
  const adminRole = await ensureWorkspaceAdminRole(workspaceId, db)
  const presetRoles = []

  for (const preset of DEFAULT_WORKSPACE_ROLE_PRESETS as readonly DefaultWorkspaceRolePreset[]) {
    if (preset.requiredModule && options.enabledModules && !options.enabledModules.has(preset.requiredModule)) {
      continue
    }
    const role = await ensureRolePreset(workspaceId, preset, db)
    if (role) presetRoles.push(role)
  }

  return [adminRole, ...presetRoles]
}
