import { timingSafeEqual } from "node:crypto"

type HeaderReader = {
  get(name: string): string | null
}

function secureCompare(left: string, right: string): boolean {
  const leftBytes = Buffer.from(left)
  const rightBytes = Buffer.from(right)
  return leftBytes.length === rightBytes.length && timingSafeEqual(leftBytes, rightBytes)
}

function isProduction(): boolean {
  return process.env.NODE_ENV === "production"
}

function isLoadTestingEnabled(): boolean {
  // LOAD_TEST_ENABLED — mavjud nom; LOAD_TESTS_ENABLED — muqobil (alias).
  return process.env.LOAD_TEST_ENABLED === "true" || process.env.LOAD_TESTS_ENABLED === "true"
}

function getConfiguredLoadTestWorkspaceId(): string | null {
  const envWorkspaceId = process.env.LOAD_TEST_WORKSPACE_ID?.trim()
  return envWorkspaceId ? envWorkspaceId : null
}

/**
 * Load-test so'rovi (proxy sid tekshiruvi va rate limitni chetlab o'tadi).
 * Productionda faqat load testing aniq yoqilgan VA LOAD_TEST_WORKSPACE_ID sozlangan
 * bo'lsa ishlaydi — aks holda secret sizib chiqsa ham istalgan workspace'ga yozib bo'lmaydi.
 */
export function isAuthorizedLoadTestRequest(headers: HeaderReader): boolean {
  if (!isLoadTestingEnabled()) return false
  if (isProduction() && !getConfiguredLoadTestWorkspaceId()) return false

  const expectedSecret = process.env.LOAD_TEST_SECRET
  const providedSecret = headers.get("x-load-test-secret") ?? ""
  if (!expectedSecret || !providedSecret) return false

  return secureCompare(providedSecret, expectedSecret)
}

export function getLoadTestWorkspaceId(headers?: HeaderReader): string | null {
  const envWorkspaceId = getConfiguredLoadTestWorkspaceId()
  if (envWorkspaceId) return envWorkspaceId

  // Header orqali workspace tanlash faqat production bo'lmagan muhitda (lokal load testlar).
  if (isProduction()) return null

  const headerWorkspaceId = headers?.get("x-load-test-workspace-id")?.trim()
  return headerWorkspaceId ? headerWorkspaceId : null
}

export function isAllowedLoadTestWorkspace(workspaceId: string, headers?: HeaderReader): boolean {
  const expectedWorkspaceId = getLoadTestWorkspaceId(headers)
  if (expectedWorkspaceId === null) {
    // Productionda workspace cheklovisiz load test hech qachon ruxsat etilmaydi.
    return !isProduction()
  }
  return workspaceId === expectedWorkspaceId
}
