import { Prisma } from "@prisma/client"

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

export function inferStageTypeFromName(name: string | null | undefined): StageType {
  const normalized = normalizeStageName(name)

  if (!normalized) return StageType.NORMAL
  if (includesAnyPart(normalized, WON_STAGE_NAME_PARTS)) return StageType.WON
  if (includesAnyPart(normalized, LOST_STAGE_NAME_PARTS)) return StageType.LOST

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

function buildStageNameContainsFilters(parts: string[]): Prisma.StageWhereInput[] {
  return parts.map((part) => ({
    name: {
      contains: part,
      mode: "insensitive",
    },
  }))
}

export function buildWonStageWhere(): Prisma.StageWhereInput {
  return {
    OR: [
      { stageType: StageType.WON },
      ...buildStageNameContainsFilters(WON_STAGE_NAME_PARTS),
    ],
  }
}

export function buildLostStageWhere(): Prisma.StageWhereInput {
  return {
    OR: [
      { stageType: StageType.LOST },
      ...buildStageNameContainsFilters(LOST_STAGE_NAME_PARTS),
    ],
  }
}

export function buildClosedStageWhere(): Prisma.StageWhereInput {
  return {
    OR: [
      buildWonStageWhere(),
      buildLostStageWhere(),
    ],
  }
}

