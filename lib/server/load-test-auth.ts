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
