import { DealStatus, StageType } from "./deal.enums"

type StageWhereScalar = string | number | boolean | Date | null
type StageWhereValue = StageWhereScalar | StageWhereClause | StageWhereValue[]
interface StageWhereClause {
  [key: string]: StageWhereValue | undefined
}
const INSENSITIVE_MODE = "insensitive" as const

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

export function inferStageTypeFromName(name: string | null | undefined): StageType {
  const normalized = normalizeStageName(name)

  if (!normalized) return StageType.NORMAL
  // LOST birinchi: "muvaffaqiyatsiz" tarkibida "muvaffaq" (won) ham bor
  if (includesAnyPart(normalized, LOST_STAGE_NAME_PARTS)) return StageType.LOST
  if (includesAnyPart(normalized, WON_STAGE_NAME_PARTS)) return StageType.WON

  return StageType.NORMAL
}

export function getEffectiveStageType(stageType: string | null | undefined, stageName: string | null | undefined): StageType {
  if (stageType === StageType.WON) return StageType.WON
  if (stageType === StageType.LOST) return StageType.LOST
  return inferStageTypeFromName(stageName)
}

export function getEffectiveDealStatus(stageType: string | null | undefined, stageName: string | null | undefined): DealStatus {
  const effectiveStageType = getEffectiveStageType(stageType, stageName)
  if (effectiveStageType === StageType.WON) return DealStatus.WON
  if (effectiveStageType === StageType.LOST) return DealStatus.LOST
  return DealStatus.OPEN
}

function buildStageNameContainsFilters(parts: string[]): StageWhereClause[] {
  return parts.map((part) => ({
    name: {
      contains: part,
      mode: INSENSITIVE_MODE,
    },
  }))
}

/**
 * Aniq stageType ustun turadi; nom bo'yicha taxmin faqat stageType "normal" bo'lganda.
 * Won nomi lost nomlariga ("muvaffaqiyatsiz", "yutqaz", "lost") mos kelsa — won emas.
 */
export function buildWonStageWhere(): StageWhereClause {
  return {
    OR: [
      { stageType: StageType.WON },
      {
        AND: [
          { stageType: StageType.NORMAL },
          { OR: buildStageNameContainsFilters(WON_STAGE_NAME_PARTS) },
          { NOT: { OR: buildStageNameContainsFilters(LOST_STAGE_NAME_PARTS) } },
        ],
      },
    ],
  }
}

export function buildLostStageWhere(): StageWhereClause {
  return {
    OR: [
      { stageType: StageType.LOST },
      {
        AND: [
          { stageType: StageType.NORMAL },
          { OR: buildStageNameContainsFilters(LOST_STAGE_NAME_PARTS) },
        ],
      },
    ],
  }
}

export function buildClosedStageWhere(): StageWhereClause {
  return {
    OR: [
      buildWonStageWhere(),
      buildLostStageWhere(),
    ],
  }
}
