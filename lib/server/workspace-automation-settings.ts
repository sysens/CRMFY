import { prisma } from "./db"
import { getWorkspaceSettings } from "./workspace-settings"

/**
 * Workspace darajasidagi opt-in avtomatlashtirish sozlamalari.
 *
 * `leadSlaEnabled`:
 *   - true / false — admin aniq yoqqan / o'chirgan;
 *   - null — sohaga (industry) ko'ra default: faqat "education_consulting" uchun yoqiq.
 *
 * Lead SLA monitor (Yangi lid 2 soat ogohlantirishi, "Bog'lanib bo'lmadi" / "O'ylab
 * ko'radi" lidlarini avtomatik yopish) va suhbat SLA ogohlantirishlari faqat
 * `leadSlaEffective === true` bo'lgan workspace'larda ishlaydi.
 */
export const LEAD_SLA_DEFAULT_INDUSTRY = "education_consulting"

export interface WorkspaceAutomationSettingsDto {
  leadSlaEnabled: boolean | null
  leadSlaEffective: boolean
}

export interface WorkspaceAutomationSettingsPatch {
  leadSlaEnabled: boolean | null
}

export function resolveLeadSlaEffective(
  leadSlaEnabled: boolean | null | undefined,
  industry: string | null | undefined
): boolean {
  if (typeof leadSlaEnabled === "boolean") return leadSlaEnabled
  return industry === LEAD_SLA_DEFAULT_INDUSTRY
}

export async function getWorkspaceAutomationSettings(
  workspaceId: string
): Promise<WorkspaceAutomationSettingsDto> {
  const [row, workspaceSettings] = await Promise.all([
    prisma.workspaceAutomationSettings.findUnique({
      where: { workspaceId },
      select: { leadSlaEnabled: true },
    }),
    getWorkspaceSettings(workspaceId),
  ])

  const leadSlaEnabled = row?.leadSlaEnabled ?? null
  return {
    leadSlaEnabled,
    leadSlaEffective: resolveLeadSlaEffective(leadSlaEnabled, workspaceSettings.industry),
  }
}

export async function updateWorkspaceAutomationSettings(
  workspaceId: string,
  patch: WorkspaceAutomationSettingsPatch
): Promise<WorkspaceAutomationSettingsDto> {
  await prisma.workspaceAutomationSettings.upsert({
    where: { workspaceId },
    create: { workspaceId, leadSlaEnabled: patch.leadSlaEnabled },
    update: { leadSlaEnabled: patch.leadSlaEnabled },
  })

  return getWorkspaceAutomationSettings(workspaceId)
}

/**
 * Lead SLA yoqilgan workspace id'lari — 2 ta so'rov bilan (N+1 emas):
 *   1) aniq (explicit) sozlamalar qatorlari;
 *   2) default yoqiq sohadagi workspace'lar.
 * Ixtiyoriy `workspaceIds` berilsa, natija shu ro'yxat bilan cheklanadi.
 */
export async function listLeadSlaEnabledWorkspaceIds(workspaceIds?: string[]): Promise<string[]> {
  if (workspaceIds && workspaceIds.length === 0) return []
  const scope = workspaceIds ? { in: Array.from(new Set(workspaceIds)) } : undefined

  const [explicitRows, defaultIndustryWorkspaces] = await Promise.all([
    prisma.workspaceAutomationSettings.findMany({
      where: {
        leadSlaEnabled: { not: null },
        ...(scope ? { workspaceId: scope } : {}),
      },
      select: { workspaceId: true, leadSlaEnabled: true },
    }),
    prisma.workspace.findMany({
      where: {
        industry: LEAD_SLA_DEFAULT_INDUSTRY,
        ...(scope ? { id: scope } : {}),
      },
      select: { id: true },
    }),
  ])

  const explicit = new Map<string, boolean | null>(
    explicitRows.map((row: { workspaceId: string; leadSlaEnabled: boolean | null }) => [
      row.workspaceId,
      row.leadSlaEnabled,
    ])
  )
  const enabled = new Set<string>()

  for (const workspace of defaultIndustryWorkspaces as Array<{ id: string }>) {
    if (explicit.get(workspace.id) !== false) enabled.add(workspace.id)
  }
  for (const [workspaceId, value] of explicit) {
    if (value === true) enabled.add(workspaceId)
  }

  return Array.from(enabled)
}
