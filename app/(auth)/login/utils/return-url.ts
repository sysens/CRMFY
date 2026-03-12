import { DEFAULT_RETURN_URL } from "../constants"

export function sanitizeReturnUrl(returnUrl?: string | null): string {
  const normalized = returnUrl?.trim()

  if (!normalized) {
    return DEFAULT_RETURN_URL
  }

  if (!normalized.startsWith("/") || normalized.startsWith("//")) {
    return DEFAULT_RETURN_URL
  }

  if (normalized.includes("://")) {
    return DEFAULT_RETURN_URL
  }

  return normalized
}
