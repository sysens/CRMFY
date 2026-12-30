const MIN_DELAY_MS = 1_000
const MAX_DELAY_MS = 60_000
const STABLE_UPTIME_MS = 60_000

/** Ketma-ket yiqilsa kutish 1s dan 60s gacha ikki baravar o'sadi; bir daqiqa ishlab turgan servis yana 1s dan boshlaydi */
export function nextRestartDelayMs(previousDelayMs: number, uptimeMs: number): number {
  if (uptimeMs >= STABLE_UPTIME_MS) return MIN_DELAY_MS
  return Math.min(Math.max(previousDelayMs * 2, MIN_DELAY_MS), MAX_DELAY_MS)
}
