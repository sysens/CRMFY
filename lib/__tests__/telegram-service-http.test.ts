import * as http from "node:http"
import type { AddressInfo } from "node:net"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"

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

describe("telegram-service /auth", () => {
  it.each([
    { name: "a body that is not JSON", body: "{oops", status: 400, error: "Invalid auth payload" },
    { name: "an unknown action", body: JSON.stringify({ action: "dance", sessionId: "s-1" }), status: 400, error: "Unknown action" },
    { name: "a body that is too large", body: "x".repeat(1_500_000), status: 413, error: "Payload too large" },
  ])("blames the request for $name", async ({ body, status, error }) => {
    await expect(post(body)).resolves.toEqual({ status, answer: { success: false, error } })
  })
})
