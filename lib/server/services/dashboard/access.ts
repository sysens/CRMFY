import type { AuthenticatedContext } from "@/lib/server/api-handler"
import { hasPermissionForAuth } from "@/lib/server/permissions"

/**
 * Dashboard ma'lumotlari uchun alohida ruxsatlar. Har bir blok o'z ruxsatiga
 * bog'langan: bitimlar — deals:view_all, vazifalar — tasks:view_all,
 * xodimlar davomati — workspace:manage (app/api/presence/history bilan bir xil).
 */
export interface DashboardAccess {
  canViewAllDeals: boolean
  canViewAllTasks: boolean
  canManageWorkspace: boolean
}

export async function resolveDashboardAccess(auth: AuthenticatedContext): Promise<DashboardAccess> {
  if (auth.member.role === "admin") {
    return { canViewAllDeals: true, canViewAllTasks: true, canManageWorkspace: true }
  }

  const [canViewAllDeals, canViewAllTasks, canManageWorkspace] = await Promise.all([
    hasPermissionForAuth(auth, "deals:view_all"),
    hasPermissionForAuth(auth, "tasks:view_all"),
    hasPermissionForAuth(auth, "workspace:manage"),
  ])

  return { canViewAllDeals, canViewAllTasks, canManageWorkspace }
}

/** Kesh kaliti uchun ruxsatlar qamrovi: "all" yoki foydalanuvchi id'si */
export function scopeKey(canViewAll: boolean, userId: string): string {
  return canViewAll ? "all" : userId
}
