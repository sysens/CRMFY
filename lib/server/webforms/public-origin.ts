import { NextRequest } from "next/server"

import { getAppUrlBase } from "@/lib/server/app-url"

export type TrustedWebformOriginFailureReason =
  | "app_origin_missing"
  | "request_origin_missing"
  | "origin_mismatch"

export interface TrustedWebformOriginResult {
  appOrigin: string | null
  requestOrigin: string | null
  isTrusted: boolean
  reason: TrustedWebformOriginFailureReason | null
}

export type TrustedWebformSubmissionFailureReason =
  | TrustedWebformOriginFailureReason
  | "invalid_referer"
  | "invalid_fetch_mode"
  | "invalid_fetch_site"

export interface TrustedWebformSubmissionResult {
  appOrigin: string | null
  requestOrigin: string | null
  isTrusted: boolean
  reason: TrustedWebformSubmissionFailureReason | null
}

function parseOrigin(value: string | null): string | null {
  if (!value) {
    return null
  }

  try {
    return new URL(value).origin
  } catch {
    return null
  }
}

export function getTrustedWebformOrigin(req: NextRequest): TrustedWebformOriginResult {
  const appUrl = getAppUrlBase()
  if (!appUrl) {
    return {
      appOrigin: null,
      requestOrigin: null,
      isTrusted: false,
      reason: "app_origin_missing",
    }
  }

  const appOrigin = new URL(appUrl).origin
  const requestOrigin = parseOrigin(req.headers.get("origin")) ?? parseOrigin(req.headers.get("referer"))

  if (!requestOrigin) {
    return {
      appOrigin,
      requestOrigin: null,
      isTrusted: false,
      reason: "request_origin_missing",
    }
  }

  if (requestOrigin !== appOrigin) {
    return {
      appOrigin,
      requestOrigin,
      isTrusted: false,
      reason: "origin_mismatch",
    }
  }

  return {
    appOrigin,
    requestOrigin,
    isTrusted: true,
    reason: null,
  }
}

export function buildTrustedWebformCorsHeaders(appOrigin: string): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": appOrigin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Webform-Submit-Token",
    Vary: "Origin",
  }
}

function parsePathname(value: string | null): string | null {
  if (!value) {
    return null
  }

  try {
    return new URL(value).pathname
  } catch {
    return null
  }
}

// Eski Safari/iOS va oddiy HTTP saytlarda brauzer Sec-Fetch-* yubormaydi (null) — bunda Origin, Referer,
// imzolangan cookie va token tekshiruvi yetarli. Yuborilgan qiymat esa to'g'ri bo'lishi shart.
function isAllowedFetchMode(value: string | null): boolean {
  return value === null || value === "cors" || value === "same-origin"
}

function isAllowedFetchSite(value: string | null): boolean {
  return value === null || value === "same-origin"
}

export function getTrustedWebformSubmissionContext(
  req: NextRequest,
  webformId: string
): TrustedWebformSubmissionResult {
  const originResult = getTrustedWebformOrigin(req)
  if (!originResult.isTrusted || !originResult.appOrigin) {
    return originResult
  }

  const refererPathname = parsePathname(req.headers.get("referer"))
  if (refererPathname !== `/webforms/${webformId}`) {
    return {
      ...originResult,
      isTrusted: false,
      reason: "invalid_referer",
    }
  }

  const fetchMode = req.headers.get("sec-fetch-mode")
  if (!isAllowedFetchMode(fetchMode)) {
    return {
      ...originResult,
      isTrusted: false,
      reason: "invalid_fetch_mode",
    }
  }

  const fetchSite = req.headers.get("sec-fetch-site")
  if (!isAllowedFetchSite(fetchSite)) {
    return {
      ...originResult,
      isTrusted: false,
      reason: "invalid_fetch_site",
    }
  }

  return originResult
}
