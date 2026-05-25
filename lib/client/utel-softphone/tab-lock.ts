interface UtelSoftphoneLock {
  ownerId: string
  expiresAt: number
}

const LOCK_KEY = "crmfy:utel-softphone-lock"
const LOCK_TTL_MS = 15_000

function readLock(): UtelSoftphoneLock | null {
  if (typeof window === "undefined") return null
  const raw = window.localStorage.getItem(LOCK_KEY)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<UtelSoftphoneLock>
    if (typeof parsed.ownerId !== "string" || typeof parsed.expiresAt !== "number") {
      return null
    }
    return { ownerId: parsed.ownerId, expiresAt: parsed.expiresAt }
  } catch {
    return null
  }
}

function writeLock(ownerId: string): void {
  window.localStorage.setItem(
    LOCK_KEY,
    JSON.stringify({
      ownerId,
      expiresAt: Date.now() + LOCK_TTL_MS,
    } satisfies UtelSoftphoneLock),
  )
}

export function acquireUtelSoftphoneLock(ownerId: string): boolean {
  if (typeof window === "undefined") return false
  const existing = readLock()
  if (existing && existing.ownerId !== ownerId && existing.expiresAt > Date.now()) {
    return false
  }
  writeLock(ownerId)
  return true
}

export function refreshUtelSoftphoneLock(ownerId: string): boolean {
  if (typeof window === "undefined") return false
  const existing = readLock()
  if (existing && existing.ownerId !== ownerId && existing.expiresAt > Date.now()) {
    return false
  }
  writeLock(ownerId)
  return true
}

export function releaseUtelSoftphoneLock(ownerId: string): void {
  if (typeof window === "undefined") return
  const existing = readLock()
  if (!existing || existing.ownerId === ownerId) {
    window.localStorage.removeItem(LOCK_KEY)
  }
}
