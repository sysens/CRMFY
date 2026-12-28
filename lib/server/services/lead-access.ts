import type { AuthContext } from "@/lib/server/auth"
import { ADMIN_ONLY_LEAD_STAGE_IDS, normalizeLeadStageId } from "@/lib/server/lead-stages"
import { canAccessEntity, type Permission } from "@/lib/server/permissions"

interface LeadAccessTarget {
  ownerId?: string | null
  status?: string | null
}

/**
 * Lid kanbani bilan bir xil ko'rinish qoidasi: `leads:*_all` ruxsati bo'lmagan xodim
 * o'z lidlarini VA egasiz lidlarni (UNASSIGNED / "Saralanmaganlar" bundan mustasno) ko'radi.
 * Ilgari board egasiz lidlarni ko'rsatardi, lekin GET/PATCH ularni 403 bilan rad etardi.
 */
export async function canAccessLead(
  auth: AuthContext,
  lead: LeadAccessTarget,
  permissionAll: Permission,
  options: { allowOwnerless?: boolean } = {}
): Promise<boolean> {
  if (await canAccessEntity(auth, lead, permissionAll)) return true
  if (options.allowOwnerless === false || lead.ownerId != null) return false

  const normalizedStatus = normalizeLeadStageId(lead.status) ?? lead.status ?? null
  return !(normalizedStatus && ADMIN_ONLY_LEAD_STAGE_IDS.has(normalizedStatus))
}
