import { DealStatus, StageType } from "./deal.enums"

const WON_STAGE_NAME_PARTS = [
  "won",
  "closed won",
  "muvaffaq",
  "yopildi (muvaffaq",
  "yutildi",
]

const LOST_STAGE_NAME_PARTS = [
  "lost",
  "closed lost",
  "rad et",
  "muvaffaqiyatsiz",
  "yutqaz",
]

function normalizeStageName(name: string | null | undefined): string {
  return (name ?? "").trim().toLowerCase()
}

function includesAnyPart(value: string, parts: string[]): boolean {
  return parts.some((part) => value.includes(part))
}

/** Faqat turi saqlanmagan eski bosqichlar uchun (scripts/repair-deal-stage-statuses.ts) */
export function inferStageTypeFromName(name: string | null | undefined): StageType {
  const normalized = normalizeStageName(name)

  if (!normalized) return StageType.NORMAL
  // LOST birinchi: "muvaffaqiyatsiz" tarkibida "muvaffaq" (won) ham bor
  if (includesAnyPart(normalized, LOST_STAGE_NAME_PARTS)) return StageType.LOST
  if (includesAnyPart(normalized, WON_STAGE_NAME_PARTS)) return StageType.WON

  return StageType.NORMAL
}

/** Xodim tanlagan tur ustun: "Faol" bosqich nomida "muvaffaq" yoki "won" bo'lsa ham bitimni yopmaydi. */
export function getEffectiveStageType(stageType: string | null | undefined, stageName: string | null | undefined): StageType {
  if (stageType === StageType.WON) return StageType.WON
  if (stageType === StageType.LOST) return StageType.LOST
  return stageType ? StageType.NORMAL : inferStageTypeFromName(stageName)
}

export function getEffectiveDealStatus(stageType: string | null | undefined, stageName: string | null | undefined): DealStatus {
  const effectiveStageType = getEffectiveStageType(stageType, stageName)
  if (effectiveStageType === StageType.WON) return DealStatus.WON
  if (effectiveStageType === StageType.LOST) return DealStatus.LOST
  return DealStatus.OPEN
}

export function buildWonStageWhere() {
  return { stageType: "won" as const }
}

export function buildLostStageWhere() {
  return { stageType: "lost" as const }
}

export function buildClosedStageWhere() {
  return { stageType: { in: ["won", "lost"] as Array<"won" | "lost"> } }
}
