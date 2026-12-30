import net from "net"

export function normalizeHost(hostname: string): string {
  let host = hostname.trim().toLowerCase()
  if (host.startsWith("[") && host.endsWith("]")) host = host.slice(1, -1)
  if (host.endsWith(".")) host = host.slice(0, -1)
  return host
}

export function isBlockedHostname(hostname: string): boolean {
  const host = normalizeHost(hostname)
  if (!host) return true
  if (host === "localhost" || host.endsWith(".localhost")) return true
  if (host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".home.arpa")) return true
  return false
}

function parseIpv4(ip: string): number[] | null {
  if (net.isIP(ip) !== 4) return null
  const parts = ip.split(".").map((part) => Number(part))
  return parts.length === 4 && parts.every((part) => Number.isInteger(part) && part >= 0 && part <= 255)
    ? parts
    : null
}

function isBlockedIpv4(parts: number[]): boolean {
  const [a, b, c] = parts
  if (a === 0) return true // "this" network / unspecified
  if (a === 10) return true // RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true // CGNAT
  if (a === 127) return true // loopback
  if (a === 169 && b === 254) return true // link-local (cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true // RFC1918
  if (a === 192 && b === 0) return true // IETF assignments / TEST-NET-1
  if (a === 192 && b === 88 && c === 99) return true // 6to4 relay anycast
  if (a === 192 && b === 168) return true // RFC1918
  if (a === 198 && (b === 18 || b === 19)) return true // benchmarking
  if (a === 198 && b === 51 && c === 100) return true // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true // TEST-NET-3
  if (a >= 224) return true // multicast, reserved, broadcast
  return false
}

function expandIpv6(ip: string): number[] | null {
  let address = ip.toLowerCase()
  const zoneIndex = address.indexOf("%")
  if (zoneIndex >= 0) address = address.slice(0, zoneIndex)

  // Oxiridagi IPv4 qismi (masalan ::ffff:127.0.0.1) → ikki hextet
  const lastColon = address.lastIndexOf(":")
  const lastPart = address.slice(lastColon + 1)
  if (lastPart.includes(".")) {
    const v4 = parseIpv4(lastPart)
    if (!v4) return null
    address =
      address.slice(0, lastColon + 1) +
      ((v4[0] << 8) | v4[1]).toString(16) +
      ":" +
      ((v4[2] << 8) | v4[3]).toString(16)
  }

  const halves = address.split("::")
  if (halves.length > 2) return null
  const head = halves[0] ? halves[0].split(":") : []
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : []

  let groups: string[]
  if (halves.length === 2) {
    const missing = 8 - head.length - tail.length
    if (missing < 1) return null
    groups = [...head, ...Array.from({ length: missing }, () => "0"), ...tail]
  } else {
    groups = head
  }

  if (groups.length !== 8) return null
  const hextets = groups.map((group) => (/^[0-9a-f]{1,4}$/.test(group) ? parseInt(group, 16) : Number.NaN))
  return hextets.some((value) => Number.isNaN(value)) ? null : hextets
}

function ipv4FromHextets(high: number, low: number): number[] {
  return [(high >> 8) & 0xff, high & 0xff, (low >> 8) & 0xff, low & 0xff]
}

function isBlockedIpv6(h: number[]): boolean {
  const zeros = (from: number, to: number) => h.slice(from, to).every((value) => value === 0)

  // ::ffff:a.b.c.d (IPv4-mapped) — ichidagi IPv4 bo'yicha tekshiriladi
  if (zeros(0, 5) && h[5] === 0xffff) return isBlockedIpv4(ipv4FromHextets(h[6], h[7]))
  // ::ffff:0:a.b.c.d (IPv4-translated)
  if (zeros(0, 4) && h[4] === 0xffff && h[5] === 0) return isBlockedIpv4(ipv4FromHextets(h[6], h[7]))
  // ::, ::1 va eskirgan IPv4-compatible ::a.b.c.d
  if (zeros(0, 6)) return true
  // NAT64 64:ff9b::/96 — ichidagi IPv4 bo'yicha
  if (h[0] === 0x64 && h[1] === 0xff9b && zeros(2, 6)) return isBlockedIpv4(ipv4FromHextets(h[6], h[7]))
  // NAT64 local-use 64:ff9b:1::/48
  if (h[0] === 0x64 && h[1] === 0xff9b && h[2] === 1) return true
  // 6to4 2002::/16 — ichidagi IPv4 bo'yicha
  if (h[0] === 0x2002) return isBlockedIpv4(ipv4FromHextets(h[1], h[2]))
  // Teredo 2001::/32 va dokumentatsiya 2001:db8::/32
  if (h[0] === 0x2001 && (h[1] === 0 || h[1] === 0x0db8)) return true
  // ULA fc00::/7, link-local fe80::/10, site-local fec0::/10, multicast ff00::/8
  if ((h[0] & 0xfe00) === 0xfc00) return true
  if ((h[0] & 0xffc0) === 0xfe80) return true
  if ((h[0] & 0xffc0) === 0xfec0) return true
  if ((h[0] & 0xff00) === 0xff00) return true
  // Faqat global unicast (2000::/3) ruxsat etiladi
  if ((h[0] & 0xe000) !== 0x2000) return true
  return false
}

/**
 * Manzil xususiy/ichki tarmoqqa tegishlimi (loopback, RFC1918, link-local, ULA, CGNAT,
 * multicast, unspecified, IPv4-mapped/NAT64/6to4 orqali yashirilgan ichki IPv4).
 * Tanib bo'lmaydigan qiymat — bloklanadi (fail closed).
 */
export function isBlockedIpAddress(ip: string): boolean {
  const normalized = normalizeHost(ip)
  if (!normalized) return true

  const family = net.isIP(normalized)
  if (family === 4) {
    const parts = parseIpv4(normalized)
    return parts ? isBlockedIpv4(parts) : true
  }
  if (family === 6) {
    const hextets = expandIpv6(normalized)
    return hextets ? isBlockedIpv6(hextets) : true
  }
  return true
}

export type WebhookUrlValidationResult = { ok: true; url: URL } | { ok: false; error: string }

/**
 * Statik URL tekshiruvi (obuna yaratish/yangilash va yetkazishdan oldin).
 * DNS bo'yicha yakuniy tekshiruv ulanish vaqtida `createSafeWebhookLookup` orqali.
 */
export function validateWebhookTargetUrl(rawUrl: string): WebhookUrlValidationResult {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    return { ok: false, error: "Webhook manzili noto'g'ri" }
  }

  const allowInsecure = process.env.WEBHOOK_ALLOW_INSECURE === "true"
  if (parsed.protocol !== "https:" && !(allowInsecure && parsed.protocol === "http:")) {
    return { ok: false, error: "Webhook manzili https:// bilan boshlanishi kerak" }
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: "Webhook manzilida login yoki parol bo'lmasligi kerak" }
  }

  const host = normalizeHost(parsed.hostname)
  if (isBlockedHostname(host) || (net.isIP(host) && isBlockedIpAddress(host))) {
    return { ok: false, error: "Ichki yoki mahalliy tarmoq manziliga webhook yuborib bo'lmaydi" }
  }

  return { ok: true, url: parsed }
}
