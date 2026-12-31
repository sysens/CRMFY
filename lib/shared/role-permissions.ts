import type { RoleAction, RoleResource } from "@/lib/server/custom-roles-core"

const CRUD = ["view", "create", "edit", "delete"] as const
const CRUD_OWN_OR_ALL = [...CRUD, "export", "view_all", "edit_all", "delete_all"] as const

/**
 * Kod haqiqatan tekshiradigan ruxsatlar. Qolgan kataklar hech narsani o'zgartirmaydi, shuning uchun
 * rollar jadvalida "—" ko'rinadi. Yangi tekshiruv qo'shilsa shu ro'yxat ham to'ldiriladi
 * (lib/__tests__/role-permissions.test.ts kod bilan solishtiradi).
 */
export const ENFORCED_ROLE_ACTIONS: Readonly<Record<RoleResource, readonly RoleAction[]>> = {
  deals: CRUD_OWN_OR_ALL,
  deal_stages: CRUD,
  leads: CRUD_OWN_OR_ALL,
  lead_stages: CRUD,
  contacts: CRUD_OWN_OR_ALL,
  tasks: [...CRUD, "view_all", "edit_all", "delete_all"],
  inbox: [...CRUD, "view_all", "create_all", "edit_all", "delete_all"],
  analytics: ["view", "export"],
  settings: ["view", "edit"],
  members: CRUD,
  pipelines: CRUD,
  automations: CRUD,
  applications: CRUD,
  universities: CRUD,
  reports: [...CRUD, "export"],
  workflows: CRUD,
}

export function isRoleActionEnforced(resource: string, action: string): boolean {
  const actions: readonly string[] = ENFORCED_ROLE_ACTIONS[resource as RoleResource] ?? []
  return actions.includes(action)
}

/** Bitta katakni almashtiradi: "Ko'rish"siz qolgan amallar ishlamaydi, shuning uchun ular birga yoqiladi va o'chadi */
export function toggleRoleAction(
  resource: string,
  current: Readonly<Record<string, boolean>>,
  action: string
): Record<string, boolean> {
  if (!current[action]) return { ...current, view: true, [action]: true }
  if (action !== "view") return { ...current, [action]: false }
  // Jadvalda ko'rinmaydigan saqlangan ruxsatlarga tegilmaydi
  return Object.fromEntries(
    Object.entries(current).map(([name, allowed]) => [name, allowed && !isRoleActionEnforced(resource, name)])
  )
}
