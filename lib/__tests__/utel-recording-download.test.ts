import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  lookup: vi.fn(),
  fetch: vi.fn(),
}))

vi.mock("node:dns/promises", () => ({
  lookup: mocks.lookup,
}))

import {
  isAllowedUtelRecordingHost,
  resolveUtelRecordingContentType,
  utelDownloadRecording,
} from "@/lib/server/utel/client"

function audioResponse(bytes: number, headers: Record<string, string> = {}) {
  return new Response(new Uint8Array(bytes).fill(1), {
    status: 200,
    headers: { "content-type": "audio/wav", ...headers },
  })
}

describe("utelDownloadRecording SSRF protection", () => {
  beforeEach(() => {
    mocks.lookup.mockReset()
    mocks.fetch.mockReset()
    mocks.lookup.mockResolvedValue([{ address: "185.74.4.10", family: 4 }])
    vi.stubGlobal("fetch", mocks.fetch)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("allows only utel.uz hosts", () => {
    expect(isAllowedUtelRecordingHost("storage.utel.uz")).toBe(true)
    expect(isAllowedUtelRecordingHost("utel.uz")).toBe(true)
    expect(isAllowedUtelRecordingHost("api.cc999.utel.uz.")).toBe(true)
    expect(isAllowedUtelRecordingHost("evilutel.uz")).toBe(false)
    expect(isAllowedUtelRecordingHost("utel.uz.evil.com")).toBe(false)
  })

  it("downloads a Utel recording with the bearer token", async () => {
    mocks.fetch.mockResolvedValue(audioResponse(16))
    const result = await utelDownloadRecording({
      recordingUrl: "https://storage.utel.uz/record.wav",
      token: "utel-token",
    })
    expect(result.contentType).toBe("audio/wav")
    expect(result.buffer.length).toBe(16)
    const [, init] = mocks.fetch.mock.calls[0] ?? []
    expect((init as RequestInit).redirect).toBe("manual")
    expect(((init as RequestInit).headers as Record<string, string>).Authorization).toBe("Bearer utel-token")
  })

  it.each([
    "https://attacker.example.com/record.wav",
    "http://storage.utel.uz/record.wav",
    "https://169.254.169.254/latest/meta-data",
    "https://user:pass@storage.utel.uz/record.wav",
  ])("never sends the token to a non-Utel / non-https URL: %s", async (recordingUrl) => {
    await expect(utelDownloadRecording({ recordingUrl, token: "utel-token" })).rejects.toThrow(/rejected/)
    expect(mocks.fetch).not.toHaveBeenCalled()
  })

  it("rejects a utel.uz host that resolves to a private IP", async () => {
    mocks.lookup.mockResolvedValue([{ address: "10.0.0.7", family: 4 }])
    await expect(
      utelDownloadRecording({ recordingUrl: "https://storage.utel.uz/record.wav", token: "t" }),
    ).rejects.toThrow(/blocked_ip/)
    expect(mocks.fetch).not.toHaveBeenCalled()
  })

  it("does not follow redirects to other hosts", async () => {
    mocks.fetch.mockResolvedValueOnce(
      new Response(null, { status: 302, headers: { location: "https://attacker.example.com/steal" } }),
    )
    await expect(
      utelDownloadRecording({ recordingUrl: "https://storage.utel.uz/record.wav", token: "t" }),
    ).rejects.toThrow(/rejected/)
    expect(mocks.fetch).toHaveBeenCalledTimes(1)
  })

  it("follows a redirect that stays on utel.uz", async () => {
    mocks.fetch
      .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: "/files/record.mp3" } }))
      .mockResolvedValueOnce(audioResponse(8, { "content-type": "audio/mpeg" }))
    const result = await utelDownloadRecording({ recordingUrl: "https://storage.utel.uz/record", token: "t" })
    expect(result.contentType).toBe("audio/mpeg")
    expect(String(mocks.fetch.mock.calls[1]?.[0])).toBe("https://storage.utel.uz/files/record.mp3")
  })

  it("rejects non-audio content", async () => {
    mocks.fetch.mockResolvedValue(new Response("<html></html>", { status: 200, headers: { "content-type": "text/html" } }))
    await expect(
      utelDownloadRecording({ recordingUrl: "https://storage.utel.uz/record.wav", token: "t" }),
    ).rejects.toThrow(/unsupported content type/)
  })

  it("accepts octet-stream only for known audio extensions", () => {
    expect(resolveUtelRecordingContentType("application/octet-stream", new URL("https://s.utel.uz/a.mp3"))).toBe("audio/mpeg")
    expect(resolveUtelRecordingContentType(null, new URL("https://s.utel.uz/a.wav"))).toBe("audio/wav")
    expect(resolveUtelRecordingContentType("application/octet-stream", new URL("https://s.utel.uz/a.html"))).toBeNull()
    expect(resolveUtelRecordingContentType("audio/ogg; codecs=opus", new URL("https://s.utel.uz/a"))).toBe("audio/ogg")
    expect(resolveUtelRecordingContentType("image/svg+xml", new URL("https://s.utel.uz/a.wav"))).toBeNull()
  })

  it("enforces the size cap via Content-Length", async () => {
    mocks.fetch.mockResolvedValue(audioResponse(4, { "content-length": String(60 * 1024 * 1024) }))
    await expect(
      utelDownloadRecording({ recordingUrl: "https://storage.utel.uz/record.wav", token: "t" }),
    ).rejects.toThrow(/exceeds/)
  })

  it("enforces the size cap on actually streamed bytes", async () => {
    mocks.fetch.mockResolvedValue(audioResponse(2048))
    await expect(
      utelDownloadRecording({ recordingUrl: "https://storage.utel.uz/record.wav", token: "t", maxBytes: 1024 }),
    ).rejects.toThrow(/exceeds/)
  })
})
