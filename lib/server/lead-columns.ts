import { normalizeLeadStageId, type LeadStageItem } from "./lead-stages"

type LeadColumn = Pick<LeadStageItem, "id" | "name" | "isConversion" | "isLost">

const LEGACY_STAGE_FALLBACK_ORDER = ["NEW", "CONTACTED", "CONVERTED", "JUNK"] as const

const LEGACY_STAGE_NAME_KEYWORDS: Readonly<Record<(typeof LEGACY_STAGE_FALLBACK_ORDER)[number], readonly string[]>> = {
  NEW: ["yangi", "new"],
  CONTACTED: ["aloqa", "contact"],
  CONVERTED: ["bitim", "convert"],
  // "rad" alohida so'z: "O'ylab ko'radi" ustuni unga mos kelmasligi kerak
  JUNK: ["keraksiz", "junk", " rad "],
}

function normalizeStageName(value: string): string {
  return ` ${value.trim().toLocaleLowerCase("uz-UZ")} `
}

/**
 * Semantik statuslar (NEW, CONTACTED, ...) voronkaning qaysi haqiqiy ustunida ko'rinishi.
 * Board va lid robotlari shu bitta qoidadan foydalanadi, aks holda ustundagi robot kartani "ko'rmaydi".
 */
export function mapLegacyLeadStatusesToColumns(leadStages: readonly LeadColumn[]): Map<string, string> {
  const ownStatuses = new Set(leadStages.map((stage) => normalizeLeadStageId(stage.id) ?? stage.id))
  const nonUnassignedStages = leadStages.filter((stage) => (normalizeLeadStageId(stage.id) ?? stage.id) !== "UNASSIGNED")
  // Konvertatsiya ustuniga faqat CONVERTED tushadi; standart ustun o'chirilgan bo'lsa lid birinchi ustunda ko'rinadi
  const openStages = nonUnassignedStages.filter((stage) => !stage.isConversion)
  const columnByStatus = new Map<string, string>()

  for (const [index, legacyStatus] of LEGACY_STAGE_FALLBACK_ORDER.entries()) {
    if (ownStatuses.has(legacyStatus)) {
      continue
    }

    const keywords = LEGACY_STAGE_NAME_KEYWORDS[legacyStatus]
    const isConvertedStatus = legacyStatus === "CONVERTED"
    // Keraksiz lid nomi o'zgartirilgan bo'lsa ham "yo'qotildi" turidagi ustunda turadi, ochiq ustunga qaytmaydi
    const lostStages = legacyStatus === "JUNK" ? openStages.filter((stage) => stage.isLost) : []
    const candidates = isConvertedStatus ? nonUnassignedStages : lostStages.length > 0 ? lostStages : openStages
    const keywordMatch =
      candidates.find((stage) => {
        const stageName = normalizeStageName(stage.name)
        return keywords.some((keyword) => stageName.includes(keyword))
      }) ?? lostStages[0]
    const stageAtIndex = nonUnassignedStages[index] ?? null
    const positionalMatch =
      isConvertedStatus || (stageAtIndex && !stageAtIndex.isConversion) ? stageAtIndex : openStages[0] ?? null
    const columnId = keywordMatch?.id ?? positionalMatch?.id ?? null
    if (columnId) {
      columnByStatus.set(legacyStatus, columnId)
    }
  }

  return columnByStatus
}

/** Lid statusi shu voronkaning qaysi ustunida ko'rinadi (ko'rinmasa — null) */
export function findLeadColumnId(leadStages: readonly LeadColumn[], status: string): string | null {
  const normalizedStatus = normalizeLeadStageId(status) ?? status
  const ownColumn = leadStages.find((stage) => (normalizeLeadStageId(stage.id) ?? stage.id) === normalizedStatus)
  return ownColumn?.id ?? mapLegacyLeadStatusesToColumns(leadStages).get(normalizedStatus) ?? null
}
