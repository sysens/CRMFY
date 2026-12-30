import { NextRequest } from "next/server"
import { expect, it, vi } from "vitest"

vi.mock("@/lib/server/db", () => ({ prisma: {} }))
vi.mock("@/lib/server/logger", () => ({
  logger: { debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() },
}))
vi.mock("@/lib/server/tiktok-client", () => ({ processTikTokWebhook: vi.fn() }))
vi.mock("@/lib/server/channel-account-resolution", () => ({ resolveConnectedAccountResolution: vi.fn() }))
vi.mock("@/lib/server/webhook-security", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server/webhook-security")>()),
  protectWebhookRequest: vi.fn(async () => null),
}))

import { POST } from "../route"
import { logger } from "@/lib/server/logger"

it.each(["", "{", "null", "[]"])("answers 400 to the body %j", async (body) => {
  const response = await POST(new NextRequest("http://localhost/api/public/tiktok/webhook", { method: "POST", body }))

  expect(response.status).toBe(400)
  expect(logger.error).not.toHaveBeenCalled()
})
