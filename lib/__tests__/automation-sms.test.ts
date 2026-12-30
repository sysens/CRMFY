import { beforeEach, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  settings: { country: null as string | null },
  send: vi.fn(async (_message: { to: string }) => ({ id: "sms-1", requestId: "sms-1" })),
}))

vi.mock("@/lib/server/workspace-settings", () => ({ getWorkspaceSettings: async () => mocks.settings }))
vi.mock("@/lib/server/httpsms-client", () => ({ sendHttpsmsMessage: mocks.send }))
vi.mock("@/lib/server/crypto", () => ({ decryptSecret: (value: string) => value }))
vi.mock("@/lib/server/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }))
vi.mock("@/lib/server/db", () => ({
  prisma: {
    channelAccount: {
      findFirst: async () => ({ id: "ca-1", externalId: "+998900000001", accessTokenEncrypted: "key", credentials: {}, status: "active" }),
    },
  },
}))

import { sendAutomationSms } from "@/lib/server/automations/sms"

beforeEach(() => vi.clearAllMocks())

it.each([
  [null, "+998901234567"],
  ["TR", "+905321234567"],
])("reads a local number by the country of the company: %s", async (country, expected) => {
  mocks.settings.country = country
  await sendAutomationSms({ workspaceId: "ws-1", to: country ? "0532 123 45 67" : "90 123 45 67", body: "Salom", requestId: "r-1" })

  expect(mocks.send.mock.calls[0]?.[0].to).toBe(expected)
})
