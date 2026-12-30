export type CallMetricBucket = "incoming" | "outgoing" | "missed"

/**
 * Har bir qo'ng'iroq uch guruhdan biriga tushadi, aks holda ularning yig'indisi "Jami"dan kam chiqadi:
 * bekor qilingan (canceled) — operatorning javobsiz qolgan qo'ng'irog'i, rad etilgan (declined) — javobsiz.
 */
export function toCallMetricBucket(callType: string | null): CallMetricBucket | null {
  if (callType === "canceled") return "outgoing"
  if (callType === "declined") return "missed"
  return callType === "incoming" || callType === "outgoing" || callType === "missed" ? callType : null
}
