import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  lookup: vi.fn(),
}))

vi.mock("node:dns/promises", () => ({
  lookup: mocks.lookup,
}))

import {
  assertSafeOutboundUrl,
  checkOutboundUrlFormat,
  isBlockedIpAddress,
  OutboundUrlBlockedError,
} from "@/lib/server/telephony/ssrf-guard"

describe("telephony SSRF guard", () => {
  beforeEach(() => {
    mocks.lookup.mockReset()
  })

  it.each([
    "0.0.0.0",
    "10.1.2.3",
    "100.64.0.1",
    "100.127.255.254",
    "127.0.0.1",
    "169.254.169.254",
    "172.16.0.1",
    "172.31.255.255",
    "192.0.0.8",
    "192.0.2.10",
    "192.168.1.1",
    "198.18.0.1",
    "198.51.100.7",
    "203.0.113.9",
    "224.0.0.1",
    "239.255.255.250",
    "240.0.0.1",
    "255.255.255.255",
  ])("blocks non-public IPv4 %s", (ip) => {
    expect(isBlockedIpAddress(ip)).toBe(true)
  })

  it.each([
    "::",
    "::1",
    "[::1]",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "::ffff:10.0.0.1",
    "::ffff:a9fe:a9fe",
    "::ffff:0:192.168.1.1",
    "::127.0.0.1",
    "64:ff9b::a00:1",
    "64:ff9b:1::1",
    "100::1",
    "2001::1",
    "2001:db8::1",
    "2002:7f00:1::",
    "3fff::1",
    "fc00::1",
    "fd12:3456:789a::1",
    "fe80::1",
    "fe80::1%eth0",
    "febf::1",
    "fec0::1",
    "ff02::1",
  ])("blocks non-public IPv6 %s", (ip) => {
    expect(isBlockedIpAddress(ip)).toBe(true)
  })

  it.each(["8.8.8.8", "93.184.216.34", "100.128.0.1", "172.32.0.1", "2606:4700:4700::1111", "::ffff:8.8.8.8", "64:ff9b::808:808", "2002:808:808::1"])(
    "allows public address %s",
    (ip) => {
      expect(isBlockedIpAddress(ip)).toBe(false)
    },
  )

  it("treats garbage as blocked", () => {
    expect(isBlockedIpAddress("")).toBe(true)
    expect(isBlockedIpAddress("not-an-ip")).toBe(true)
    expect(isBlockedIpAddress("999.1.1.1")).toBe(true)
  })

  it("rejects bad URL formats without DNS", () => {
    expect(checkOutboundUrlFormat("ftp://pbx.example.com")).toEqual({ ok: false, reason: "protocol_not_allowed" })
    expect(checkOutboundUrlFormat("file:///etc/passwd")).toEqual({ ok: false, reason: "protocol_not_allowed" })
    expect(checkOutboundUrlFormat("https://user:pass@pbx.example.com")).toEqual({ ok: false, reason: "credentials_in_url" })
    expect(checkOutboundUrlFormat("http://localhost:8088")).toEqual({ ok: false, reason: "blocked_hostname" })
    expect(checkOutboundUrlFormat("http://pbx.local:8088")).toEqual({ ok: false, reason: "blocked_hostname" })
    expect(checkOutboundUrlFormat("http://metadata.google.internal")).toEqual({ ok: false, reason: "blocked_hostname" })
    expect(checkOutboundUrlFormat("http://169.254.169.254/latest")).toEqual({ ok: false, reason: "blocked_ip" })
    // WHATWG URL normalizes decimal / hex IPv4 literals before the IP check
    expect(checkOutboundUrlFormat("http://2130706433/")).toEqual({ ok: false, reason: "blocked_ip" })
    expect(checkOutboundUrlFormat("http://0x7f.0.0.1/")).toEqual({ ok: false, reason: "blocked_ip" })
    expect(checkOutboundUrlFormat("http://[::ffff:127.0.0.1]:8088/")).toEqual({ ok: false, reason: "blocked_ip" })
    expect(checkOutboundUrlFormat("not a url")).toEqual({ ok: false, reason: "invalid_url" })
    expect(checkOutboundUrlFormat("https://pbx.example.com:8089/ari").ok).toBe(true)
    expect(mocks.lookup).not.toHaveBeenCalled()
  })

  it("enforces an optional host allowlist", () => {
    const result = checkOutboundUrlFormat("https://evil.example.com/a.wav", {
      allowedProtocols: ["https:"],
      isHostAllowed: (host) => host.endsWith(".utel.uz"),
    })
    expect(result).toEqual({ ok: false, reason: "host_not_allowed" })
  })

  it("blocks hostnames that resolve to any private address", async () => {
    mocks.lookup.mockResolvedValue([
      { address: "93.184.216.34", family: 4 },
      { address: "10.0.0.5", family: 4 },
    ])
    await expect(assertSafeOutboundUrl("https://pbx.example.com/ari")).rejects.toMatchObject({
      reason: "blocked_ip",
    })
  })

  it("blocks hostnames resolving to IPv4-mapped loopback", async () => {
    mocks.lookup.mockResolvedValue([{ address: "::ffff:127.0.0.1", family: 6 }])
    await expect(assertSafeOutboundUrl("https://rebind.example.com")).rejects.toBeInstanceOf(OutboundUrlBlockedError)
  })

  it("fails closed when DNS resolution fails or is empty", async () => {
    mocks.lookup.mockRejectedValueOnce(Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" }))
    await expect(assertSafeOutboundUrl("https://nope.example.com")).rejects.toMatchObject({
      reason: "dns_lookup_failed",
    })
    mocks.lookup.mockResolvedValueOnce([])
    await expect(assertSafeOutboundUrl("https://empty.example.com")).rejects.toMatchObject({
      reason: "dns_lookup_failed",
    })
  })

  it("allows public hosts and resolves all addresses", async () => {
    mocks.lookup.mockResolvedValue([
      { address: "93.184.216.34", family: 4 },
      { address: "2606:2800:220:1:248:1893:25c8:1946", family: 6 },
    ])
    const url = await assertSafeOutboundUrl("https://pbx.example.com:8089/ari")
    expect(url.hostname).toBe("pbx.example.com")
    expect(mocks.lookup).toHaveBeenCalledWith("pbx.example.com", { all: true, verbatim: true })
  })
})
