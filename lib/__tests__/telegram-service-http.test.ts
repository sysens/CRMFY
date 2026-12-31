import * as http from "node:http"
import type { AddressInfo } from "node:net"
import type { Api, TelegramClient } from "telegram"
import { iterDownload, type IterDownloadFunction } from "telegram/client/downloads"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("../../telegram-service/config", () => ({ API_ID: 1, API_HASH: "hash", prisma: {} }))

let server: http.Server
let url: string

function post(body: string) {
  return new Promise<{ status: number | undefined; answer: unknown }>((resolve, reject) => {
    const request = http.request(
      url,
      { method: "POST", headers: { "Content-Type": "application/json", "X-Telegram-Service-Key": "key" } },
      (response) => {
        let text = ""
        response.on("data", (chunk) => (text += chunk))
        response.on("end", () => resolve({ status: response.statusCode, answer: JSON.parse(text) }))
      }
    )
    request.on("error", reject)
    request.end(body)
  })
}

beforeAll(async () => {
  vi.stubEnv("TELEGRAM_SERVICE_API_KEY", "key")
  // Any free port of this machine only.
  const listen = http.Server.prototype.listen
  vi.spyOn(http.Server.prototype, "listen").mockImplementation(function (this: http.Server) {
    return listen.call(this, 0, "127.0.0.1")
  })
  const { startHttpServer } = await import("../../telegram-service/http-server")
  server = startHttpServer({ subscriber: null, publisher: null })
  await vi.waitFor(() => expect(server.listening).toBe(true))
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/auth`
})

afterAll(() => {
  server.closeAllConnections()
  server.close()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

describe("telegram-service /media", () => {
  const PART = 512 * 1024
  const file = Buffer.alloc(PART * 2 + 1000, 0).map((_, index) => index % 251)
  const asked: number[] = []
  const giveBytes = vi.fn()

  async function getMedia(fileId: string, headers: Record<string, string> = {}) {
    const query = new URLSearchParams({ channelAccountId: "acc-1", fileId, mediaType: "video/mp4" })
    return fetch(url.replace("/auth", `/media?${query}`), { headers: { "X-Telegram-Service-Key": "key", ...headers } })
  }

  beforeEach(async () => {
    asked.length = 0
    giveBytes.mockImplementation(async ({ offset, limit }: Api.upload.GetFile) => {
      const start = offset.toJSNumber()
      asked.push(start)
      return { bytes: file.subarray(start, start + limit) }
    })
    const { activeClients } = await import("../../telegram-service/state")
    // The library's own downloader, only its network request is replaced.
    const client = { connected: true, _log: { info: vi.fn(), debug: vi.fn() }, getSender: async () => ({ dcId: 2 }), invokeWithSender: giveBytes }
    activeClients.set("acc-1", {
      ...client,
      iterDownload: (params: IterDownloadFunction) => iterDownload(client as unknown as TelegramClient, params),
    } as unknown as TelegramClient)
  })

  it("sends a whole file", async () => {
    const response = await getMedia(`1_2_cmVm_${file.length}`)

    expect(response.status).toBe(200)
    expect(response.headers.get("content-type")).toBe("video/mp4")
    expect(response.headers.get("content-length")).toBe(String(file.length))
    expect(Buffer.from(await response.arrayBuffer()).equals(file)).toBe(true)
  })

  it.each([
    { name: "from the middle to the end", range: `bytes=${PART + 10}-`, start: PART + 10, end: file.length - 1, parts: [PART, PART * 2] },
    { name: "across two parts", range: `bytes=${PART - 5}-${PART + 5}`, start: PART - 5, end: PART + 5, parts: [0, PART] },
    { name: "the last bytes", range: "bytes=-100", start: file.length - 100, end: file.length - 1, parts: [PART * 2] },
  ])("sends only the asked part: $name", async ({ range, start, end, parts }) => {
    const response = await getMedia(`1_2_cmVm_${file.length}`, { Range: range })

    expect(response.status).toBe(206)
    expect(response.headers.get("content-range")).toBe(`bytes ${start}-${end}/${file.length}`)
    expect(Buffer.from(await response.arrayBuffer()).equals(file.subarray(start, end + 1))).toBe(true)
    expect(asked).toEqual(parts)
  })

  it("sends an old file whose size is not known as a whole", async () => {
    const response = await getMedia("1_2_cmVm", { Range: "bytes=10-" })

    expect(response.status).toBe(200)
    expect((await response.arrayBuffer()).byteLength).toBe(file.length)
  })

  it("answers with the reason when Telegram gives no file, and only to the CRM", async () => {
    giveBytes.mockRejectedValue(new Error("400: FILE_REFERENCE_EXPIRED"))

    expect((await getMedia("1_2_cmVm_10")).status).toBe(410)
    expect((await getMedia("not-an-id")).status).toBe(502)
    expect((await getMedia("1_2_cmVm_10", { "X-Telegram-Service-Key": "wrong" })).status).toBe(401)
  })
})

describe("telegram-service /auth", () => {
  it.each([
    { name: "a body that is not JSON", body: "{oops", status: 400, error: "Invalid auth payload" },
    { name: "an unknown action", body: JSON.stringify({ action: "dance", sessionId: "s-1" }), status: 400, error: "Unknown action" },
    { name: "a body that is too large", body: "x".repeat(1_500_000), status: 413, error: "Payload too large" },
  ])("blames the request for $name", async ({ body, status, error }) => {
    await expect(post(body)).resolves.toEqual({ status, answer: { success: false, error } })
  })
})
