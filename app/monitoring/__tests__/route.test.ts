import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { POST } from "../route"

const DSN = "https://public@sentry.example.com/42"

function envelopeRequest(body: Buffer<ArrayBuffer>) {
  return new NextRequest("http://localhost/monitoring", { method: "POST", body })
}

describe("POST /monitoring (Sentry tunnel)", () => {
  const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => new Response(null, { status: 200 }))

  beforeEach(() => {
    fetchMock.mockClear()
    vi.stubGlobal("fetch", fetchMock)
    vi.stubEnv("SENTRY_DSN", DSN)
    vi.stubEnv("ENABLE_SENTRY_DEV", "true")
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it("forwards binary replay payloads byte for byte", async () => {
    // gzip baytlari UTF-8 emas: matn sifatida o'qilsa buziladi
    const envelope = Buffer.concat([
      Buffer.from(`${JSON.stringify({ dsn: DSN })}\n${JSON.stringify({ type: "replay_recording" })}\n`),
      Buffer.from([0x1f, 0x8b, 0x08, 0x00, 0xff, 0xfe, 0x80, 0x0a, 0xc3]),
    ])

    const response = await POST(envelopeRequest(envelope))

    expect(response.status).toBe(204)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe("https://sentry.example.com/api/42/envelope/")
    expect(envelope.equals(init.body as Buffer)).toBe(true)
  })

  it("rejects an empty envelope and does not forward another project's envelope", async () => {
    expect((await POST(envelopeRequest(Buffer.from("\n")))).status).toBe(400)

    const foreign = Buffer.from(`${JSON.stringify({ dsn: "https://public@sentry.example.com/7" })}\n{}`)
    expect((await POST(envelopeRequest(foreign))).status).toBe(204)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
