import type { NextRequest } from "next/server"
import { getIP } from "@/lib/server/rate-limit"

export interface RequestContext {
  ipAddress: string
  userAgent: string
}

function normalizeRequestContextIp(ipAddress: string): string {
  if (ipAddress === "local-dev") {
    return "unknown"
  }

  return ipAddress
}

function normalizeUserAgent(userAgent: string): string {
  return userAgent.trim().toLowerCase().split(" ")[0]?.split("/")[0] || userAgent.trim().toLowerCase()
}

function normalizeIpPrefix(ipAddress: string): string | null {
  const normalized = ipAddress.trim().replace(/^::ffff:(?=\d+\.)/i, "")
  if (!normalized || normalized === "unknown") {
    return null
  }

  if (normalized.includes(":")) {
    // "::" qisqartirilgan nol guruhlarni bildiradi: 2001:db8::1 -> 2001:db8:0:0
    const [head, tail] = normalized.split("::").map((part) => (part ? part.split(":") : []))
    const zeros = tail ? Array<string>(Math.max(0, 8 - head.length - tail.length)).fill("0") : []
    return [...head, ...zeros, ...(tail ?? [])].slice(0, 4).join(":")
  }

  const octets = normalized.split(".")
  if (octets.length === 4) {
    return octets.slice(0, 2).join(".")
  }

  return normalized
}

export function extractRequestContext(req?: Pick<NextRequest, "headers"> | Request | null): RequestContext {
  const ipAddress = req ? normalizeRequestContextIp(getIP(req)) : "unknown"
  const userAgent = req?.headers.get("user-agent") || "unknown"

  return {
    ipAddress,
    userAgent,
  }
}

export function isRequestContextCompatible(
  stored: RequestContext,
  current: RequestContext,
  options: { strict?: boolean } = {}
): boolean {
  const strict = options.strict === true
  const storedUa = normalizeUserAgent(stored.userAgent)
  const currentUa = normalizeUserAgent(current.userAgent)
  const sameUa =
    stored.userAgent === "unknown" ||
    current.userAgent === "unknown" ||
    storedUa === currentUa

  if (!sameUa && strict) {
    return false
  }

  const storedIpPrefix = normalizeIpPrefix(stored.ipAddress)
  const currentIpPrefix = normalizeIpPrefix(current.ipAddress)
  const sameIpPrefix =
    !storedIpPrefix ||
    !currentIpPrefix ||
    stored.ipAddress === current.ipAddress ||
    storedIpPrefix === currentIpPrefix

  if (strict) {
    return sameUa && sameIpPrefix
  }

  if (!sameIpPrefix && !sameUa) {
    return false
  }

  return true
}
