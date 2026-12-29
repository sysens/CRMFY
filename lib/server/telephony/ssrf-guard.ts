/**
 * SSRF guard for server-side requests to user/provider supplied URLs
 * (PBX / Asterisk ARI base URLs, telephony recording URLs).
 *
 * - Faqat http/https (yoki chaqiruvchi ko'rsatgan protokollar)
 * - URL ichida login/parol taqiqlanadi
 * - localhost / *.local / *.internal kabi ichki nomlar bloklanadi
 * - Hostname DNS orqali resolve qilinadi va BARCHA manzillar tekshiriladi:
 *   private, loopback, link-local, unique-local, CGNAT, unspecified, multicast,
 *   documentation/benchmark/reserved diapazonlar (IPv4 va IPv6, IPv4-mapped IPv6 ham).
 *
 * Eslatma: DNS tekshiruvi va fetch'ning o'z DNS so'rovi orasida (DNS rebinding) kichik
 * TOCTOU oynasi qoladi; shuning uchun chaqiruvchilar `redirect: "manual"` ishlatishi va
 * har bir redirect hop'ni qayta tekshirishi kerak.
 */

import { lookup } from "node:dns/promises"
import net from "node:net"

export type OutboundUrlBlockReason =
  | "invalid_url"
  | "protocol_not_allowed"
  | "credentials_in_url"
  | "blocked_hostname"
  | "blocked_ip"
  | "dns_lookup_failed"
  | "host_not_allowed"

export class OutboundUrlBlockedError extends Error {
  constructor(public readonly reason: OutboundUrlBlockReason) {
    super(`Outbound URL blocked: ${reason}`)
    this.name = "OutboundUrlBlockedError"
  }
}

export interface AssertSafeOutboundUrlOptions {
  /** Default: ["http:", "https:"] */
  allowedProtocols?: readonly string[]
  /** Optional extra hostname allowlist check (runs before DNS resolution). */
  isHostAllowed?: (hostname: string) => boolean
}

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "metadata",
  "metadata.google.internal",
  "instance-data",
  "kubernetes.default",
])

const BLOCKED_HOSTNAME_SUFFIXES = [".localhost", ".local", ".internal", ".localdomain", ".home.arpa"]

function parseIpv4(ip: string): [number, number, number, number] | null {
  if (net.isIP(ip) !== 4) return null
  const parts = ip.split(".").map((part) => Number(part))
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return null
  }
  return [parts[0], parts[1], parts[2], parts[3]]
}

function isBlockedIpv4(ip: string): boolean {
  const parts = parseIpv4(ip)
  if (!parts) return true
  const [a, b, c] = parts

  if (a === 0) return true // 0.0.0.0/8 unspecified / "this network"
  if (a === 10) return true // 10.0.0.0/8 private
  if (a === 100 && b >= 64 && b <= 127) return true // 100.64.0.0/10 CGNAT
  if (a === 127) return true // loopback
  if (a === 169 && b === 254) return true // link-local (cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true // 172.16.0.0/12 private
  if (a === 192 && b === 0 && c === 0) return true // 192.0.0.0/24 IETF protocol assignments
  if (a === 192 && b === 0 && c === 2) return true // TEST-NET-1
  if (a === 192 && b === 88 && c === 99) return true // 6to4 relay anycast
  if (a === 192 && b === 168) return true // 192.168.0.0/16 private
  if (a === 198 && (b === 18 || b === 19)) return true // benchmarking
  if (a === 198 && b === 51 && c === 100) return true // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true // TEST-NET-3
  if (a >= 224) return true // multicast (224/4), reserved (240/4), broadcast

  return false
}

/** Expands an IPv6 address (optionally with an embedded dotted IPv4 tail) into 8 hextets. */
function expandIpv6(ip: string): number[] | null {
  let value = ip.trim().toLowerCase()
  const zoneIndex = value.indexOf("%")
  if (zoneIndex >= 0) value = value.slice(0, zoneIndex)
  if (net.isIP(value) !== 6) return null

  let tail: number[] = []
  const lastColon = value.lastIndexOf(":")
  const lastPart = value.slice(lastColon + 1)
  if (lastPart.includes(".")) {
    const v4 = parseIpv4(lastPart)
    if (!v4) return null
    tail = [(v4[0] << 8) | v4[1], (v4[2] << 8) | v4[3]]
    value = value.slice(0, lastColon + 1) + "0:0"
  }

  const doubleColon = value.indexOf("::")
  let groups: string[]
  if (doubleColon >= 0) {
    const head = value.slice(0, doubleColon).split(":").filter((part) => part.length > 0)
    const rest = value.slice(doubleColon + 2).split(":").filter((part) => part.length > 0)
    const missing = 8 - head.length - rest.length
    if (missing < 0) return null
    groups = [...head, ...Array<string>(missing).fill("0"), ...rest]
  } else {
    groups = value.split(":")
  }
  if (groups.length !== 8) return null

  const hextets = groups.map((group) => Number.parseInt(group, 16))
  if (hextets.some((hextet) => !Number.isInteger(hextet) || hextet < 0 || hextet > 0xffff)) return null

  if (tail.length === 2) {
    hextets[6] = tail[0]
    hextets[7] = tail[1]
  }
  return hextets
}

function embeddedIpv4(high: number, low: number): string {
  return `${high >> 8}.${high & 0xff}.${low >> 8}.${low & 0xff}`
}

function isBlockedIpv6(ip: string): boolean {
  const h = expandIpv6(ip)
  if (!h) return true

  const firstFiveZero = h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0

  // ::ffff:a.b.c.d (IPv4-mapped) -> judge the embedded IPv4
  if (firstFiveZero && h[5] === 0xffff) return isBlockedIpv4(embeddedIpv4(h[6], h[7]))
  // ::ffff:0:a.b.c.d (IPv4-translated, RFC 2765)
  if (h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0xffff && h[5] === 0) {
    return isBlockedIpv4(embeddedIpv4(h[6], h[7]))
  }
  // ::/96 — :: (unspecified), ::1 (loopback) and deprecated IPv4-compatible ::a.b.c.d
  if (firstFiveZero && h[5] === 0) return true
  // 64:ff9b::/96 NAT64 well-known prefix -> embedded IPv4
  if (h[0] === 0x64 && h[1] === 0xff9b && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0) {
    return isBlockedIpv4(embeddedIpv4(h[6], h[7]))
  }
  // 64:ff9b:1::/48 local-use NAT64
  if (h[0] === 0x64 && h[1] === 0xff9b && h[2] === 1) return true
  // 100::/64 discard-only
  if (h[0] === 0x100 && h[1] === 0 && h[2] === 0 && h[3] === 0) return true
  // 2001::/23 IETF protocol assignments (incl. Teredo 2001::/32), 2001:db8::/32 documentation
  if (h[0] === 0x2001 && (h[1] < 0x200 || h[1] === 0xdb8)) return true
  // 2002::/16 6to4 -> embedded IPv4 in hextets 1-2
  if (h[0] === 0x2002) return isBlockedIpv4(embeddedIpv4(h[1], h[2]))
  // 3fff::/20 documentation (RFC 9637)
  if (h[0] === 0x3fff && (h[1] & 0xf000) === 0) return true
  // fc00::/7 unique-local
  if ((h[0] & 0xfe00) === 0xfc00) return true
  // fe80::/10 link-local, fec0::/10 site-local (deprecated)
  if ((h[0] & 0xffc0) === 0xfe80 || (h[0] & 0xffc0) === 0xfec0) return true
  // ff00::/8 multicast
  if ((h[0] & 0xff00) === 0xff00) return true

  return false
}

/** True when the IP literal must never be reached by server-side requests. Invalid input => blocked. */
export function isBlockedIpAddress(ip: string): boolean {
  const value = ip.trim().replace(/^\[|\]$/g, "")
  if (!value) return true
  const version = net.isIP(value.split("%")[0] ?? "")
  if (version === 4) return isBlockedIpv4(value)
  if (version === 6) return isBlockedIpv6(value)
  return true
}

function normalizeHostname(hostname: string): string {
  return hostname.trim().toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "")
}

export function isBlockedHostname(hostname: string): boolean {
  const host = normalizeHostname(hostname)
  if (!host) return true
  if (BLOCKED_HOSTNAMES.has(host)) return true
  return BLOCKED_HOSTNAME_SUFFIXES.some((suffix) => host.endsWith(suffix))
}

/**
 * Synchronous, format-level check (no DNS). Useful for schema validation; server-side
 * fetches must still call `assertSafeOutboundUrl` right before the request.
 */
export function checkOutboundUrlFormat(
  rawUrl: string | URL,
  options: AssertSafeOutboundUrlOptions = {},
): { ok: true; url: URL } | { ok: false; reason: OutboundUrlBlockReason } {
  let url: URL
  try {
    url = rawUrl instanceof URL ? new URL(rawUrl.toString()) : new URL(rawUrl)
  } catch {
    return { ok: false, reason: "invalid_url" }
  }

  const allowedProtocols = options.allowedProtocols ?? ["http:", "https:"]
  if (!allowedProtocols.includes(url.protocol)) return { ok: false, reason: "protocol_not_allowed" }
  if (url.username || url.password) return { ok: false, reason: "credentials_in_url" }

  const host = normalizeHostname(url.hostname)
  if (isBlockedHostname(host)) return { ok: false, reason: "blocked_hostname" }
  if (net.isIP(host) && isBlockedIpAddress(host)) return { ok: false, reason: "blocked_ip" }
  if (options.isHostAllowed && !options.isHostAllowed(host)) return { ok: false, reason: "host_not_allowed" }

  return { ok: true, url }
}

/**
 * Validates the URL and resolves its hostname; throws `OutboundUrlBlockedError` when the
 * URL (or ANY resolved address) points to a non-public destination.
 */
export async function assertSafeOutboundUrl(
  rawUrl: string | URL,
  options: AssertSafeOutboundUrlOptions = {},
): Promise<URL> {
  const checked = checkOutboundUrlFormat(rawUrl, options)
  if (!checked.ok) throw new OutboundUrlBlockedError(checked.reason)

  const host = normalizeHostname(checked.url.hostname)
  if (net.isIP(host)) return checked.url

  let addresses: Array<{ address: string }>
  try {
    addresses = await lookup(host, { all: true, verbatim: true })
  } catch {
    throw new OutboundUrlBlockedError("dns_lookup_failed")
  }
  if (!Array.isArray(addresses) || addresses.length === 0) {
    throw new OutboundUrlBlockedError("dns_lookup_failed")
  }
  if (addresses.some((entry) => isBlockedIpAddress(entry.address))) {
    throw new OutboundUrlBlockedError("blocked_ip")
  }

  return checked.url
}
