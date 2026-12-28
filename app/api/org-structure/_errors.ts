import type { NextResponse } from "next/server"

import { badRequest } from "@/lib/server/responses"
import { isOrgStructureValidationError } from "@/lib/server/services/org-structure/org-structure.errors"

/** Validatsiya xatolarini 400 ga aylantiradi; boshqa xatolar withAuth → handleApiError'ga o'tadi. */
export function toOrgStructureErrorResponse(error: unknown): NextResponse | null {
  if (isOrgStructureValidationError(error)) {
    return badRequest(error.message)
  }
  return null
}

export async function withOrgStructureErrors(handler: () => Promise<NextResponse>): Promise<NextResponse> {
  try {
    return await handler()
  } catch (error) {
    const mapped = toOrgStructureErrorResponse(error)
    if (mapped) return mapped
    throw error
  }
}
