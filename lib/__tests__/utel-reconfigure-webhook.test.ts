import { beforeEach, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  update: vi.fn(),
  utelListWebhooks: vi.fn(async () => []),
  utelSetWebhooks: vi.fn(async () => {}),
}))

vi.mock("@/lib/server/db", () => ({ prisma: { utelAccount: { findFirst: mocks.findFirst, update: mocks.update } } }))
vi.mock("@/lib/server/crypto", () => ({ decryptSecret: () => "token", encryptSecret: (value: string) => value }))
vi.mock("@/lib/server/cache/workspace-cache", () => ({ invalidateConversationsCache: vi.fn(async () => {}) }))
vi.mock("@/lib/server/utel/projection", () => ({ persistUtelCallProjection: vi.fn(), toInputJson: vi.fn() }))
vi.mock("@/lib/server/utel/extension-access", () => ({ isUtelOperatorMember: vi.fn() }))
vi.mock("@/lib/server/utel/client", () => ({
  buildWebhookConfig: (config: unknown) => config,
  utelListWebhooks: mocks.utelListWebhooks,
  utelSetWebhooks: mocks.utelSetWebhooks,
}))

import { reconfigureUtelWebhook } from "@/lib/server/utel/service"

const account = (status: string, channelStatus: string) => ({
  id: "utel-1",
  status,
  accessTokenEncrypted: "encrypted",
  webhookSecret: "secret",
  apiBaseUrl: "https://api.cc999.utel.uz",
  configuredEvents: [],
  channelAccount: { status: channelStatus },
})

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv("PUBLIC_BASE_URL", "https://crm.test")
})

it.each([
  ["disconnected", "disconnected"],
  ["connected", "disconnected"], // eski xato qoldirgan "soxta ulangan" holat
])("refuses to configure the webhook of a disconnected channel (%s/%s)", async (status, channelStatus) => {
  mocks.findFirst.mockResolvedValue(account(status, channelStatus))

  await expect(reconfigureUtelWebhook({ workspaceId: "ws-1" })).resolves.toMatchObject({ success: false })
  expect(mocks.utelSetWebhooks).not.toHaveBeenCalled()
  expect(mocks.update).not.toHaveBeenCalled()
})

it("does not overwrite the webhooks of other systems when their list cannot be read", async () => {
  mocks.findFirst.mockResolvedValue(account("connected", "connected"))
  mocks.utelListWebhooks.mockRejectedValueOnce(new Error("timeout"))

  await expect(reconfigureUtelWebhook({ workspaceId: "ws-1" })).resolves.toEqual({ success: false, error: "timeout" })
  expect(mocks.utelSetWebhooks).not.toHaveBeenCalled()
  expect(mocks.update).toHaveBeenCalledWith({ where: { id: "utel-1" }, data: { lastError: "timeout" } })
})

it("configures the webhook of a connected channel", async () => {
  mocks.findFirst.mockResolvedValue(account("error", "connected"))

  await expect(reconfigureUtelWebhook({ workspaceId: "ws-1" })).resolves.toEqual({
    success: true,
    webhookUrl: "https://crm.test/api/public/utel/webhook/secret",
  })
  expect(mocks.update).toHaveBeenCalledTimes(1)
})
