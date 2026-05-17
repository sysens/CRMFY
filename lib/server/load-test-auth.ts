import { timingSafeEqual } from "node:crypto"

type HeaderReader = {
  get(name: string): string | null
}

function secureCompare(left: string, right: string): boolean {
  if (left.length !== right.length) return false
  return timingSafeEqual(Buffer.from(left), Buffer.from(right))
}

export function isAuthorizedLoadTestRequest(headers: HeaderReader): boolean {
  if (process.env.LOAD_TEST_ENABLED !== "true") return false

  const expectedSecret = process.env.LOAD_TEST_SECRET
  const providedSecret = headers.get("x-load-test-secret") ?? ""
  if (!expectedSecret || !providedSecret) return false

  return secureCompare(providedSecret, expectedSecret)
}

export function getLoadTestWorkspaceId(headers?: HeaderReader): string | null {
  const envWorkspaceId = process.env.LOAD_TEST_WORKSPACE_ID?.trim()
  if (envWorkspaceId) return envWorkspaceId

  const headerWorkspaceId = headers?.get("x-load-test-workspace-id")?.trim()
  return headerWorkspaceId ? headerWorkspaceId : null
}

export function isAllowedLoadTestWorkspace(workspaceId: string, headers?: HeaderReader): boolean {
  const expectedWorkspaceId = getLoadTestWorkspaceId(headers)
  return expectedWorkspaceId === null || workspaceId === expectedWorkspaceId
}
