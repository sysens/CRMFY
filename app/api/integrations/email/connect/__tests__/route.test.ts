import { beforeEach, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({
  createTransport: vi.fn(),
  verify: vi.fn(),
  disconnect: vi.fn(async () => true),
  lookup: vi.fn(),
  tx: { channelAccount: { findMany: vi.fn(), create: vi.fn() } },
}))

vi.mock("node:dns/promises", () => ({ default: { lookup: mocks.lookup }, lookup: mocks.lookup }))
vi.mock("nodemailer", () => ({ default: { createTransport: mocks.createTransport } }))
vi.mock("@/lib/server/auth", () => ({
  getAuth: async () => ({ workspace: { id: "ws-1" }, user: { id: "admin-1" }, membership: { role: "admin" } }),
}))
vi.mock("@/lib/server/csrf", () => ({ validateCsrfToken: async () => ({ valid: true }) }))
vi.mock("@/lib/server/crypto", () => ({ encryptSecret: (value: string) => `enc:${value}`, decryptSecret: vi.fn() }))
vi.mock("@/lib/server/db", () => ({
  prisma: {
    channelAccount: { findFirst: vi.fn(async () => null), findMany: mocks.tx.channelAccount.findMany },
    $transaction: async (run: (tx: object) => unknown) => run(mocks.tx),
  },
}))
vi.mock("@/app/api/integrations/_lib/channel-account-lifecycle", () => ({ softDisconnectChannelAccount: mocks.disconnect }))
vi.mock("@/lib/server/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock("@/lib/server/permissions", () => ({ hasIntegrationSettingsAccessForAuth: async () => true }))

import { POST } from "@/app/api/integrations/email/connect/route"
import { GET } from "@/app/api/integrations/email/status/route"

const form = {
  fromEmail: "info@markaz.uz",
  replyTo: "",
  smtpHost: "smtp.markaz.uz",
  smtpPort: 465,
  secure: true,
  username: "info@markaz.uz",
  password: "secret",
}

async function connect(body: Record<string, unknown> = {}) {
  const response = await POST(
    new NextRequest("http://localhost/api/integrations/email/connect", {
      method: "POST",
      body: JSON.stringify({ ...form, ...body }),
    })
  )
  return { status: response.status, error: (await response.json()).error as string | undefined }
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.verify.mockResolvedValue(true)
  mocks.tx.channelAccount.findMany.mockResolvedValue([])
  mocks.lookup.mockResolvedValue([{ address: "8.8.8.8", family: 4 }])
  mocks.createTransport.mockReturnValue({ verify: mocks.verify, close: vi.fn() })
  mocks.tx.channelAccount.create.mockImplementation(async ({ data }: { data: object }) => ({ id: "ca-1", ...data }))
})

it("saves the account only after a successful SMTP login", async () => {
  expect((await connect()).status).toBe(200)

  expect(mocks.createTransport).toHaveBeenCalledWith(
    expect.objectContaining({
      host: "smtp.markaz.uz",
      port: 465,
      secure: true,
      auth: { user: "info@markaz.uz", pass: "secret" },
      connectionTimeout: 10_000,
    })
  )
  expect(mocks.tx.channelAccount.create).toHaveBeenCalledTimes(1)
})

it("keeps one sending address: the new one replaces the old one", async () => {
  mocks.tx.channelAccount.findMany.mockResolvedValue([{ id: "ca-old" }])

  await connect()

  expect(mocks.tx.channelAccount.findMany.mock.calls[0][0].where).toMatchObject({ workspaceId: "ws-1", id: { not: "ca-1" } })
  expect(mocks.disconnect.mock.calls).toEqual([[{ workspaceId: "ws-1", channelAccountId: "ca-old" }, mocks.tx]])
})

it("explains that a port without encryption is refused", async () => {
  mocks.verify.mockRejectedValue(Object.assign(new Error("STARTTLS"), { code: "ETLS" }))

  expect((await connect({ smtpPort: 25, secure: false })).error).toMatch(/shifrlangan ulanishni qo'llamaydi/)
  expect(mocks.tx.channelAccount.create).not.toHaveBeenCalled()
})

it.each([
  ["EAUTH", /username yoki parol noto'g'ri/],
  ["ESOCKET", /serverga ulanib bo'lmadi/],
])("does not save when the check fails with %s", async (code, message) => {
  mocks.verify.mockRejectedValue(Object.assign(new Error("535 internal server text"), { code }))

  const result = await connect()

  expect(result.status).toBe(400)
  expect(result.error).toMatch(message)
  expect(result.error).not.toContain("internal server text")
  expect(mocks.tx.channelAccount.create).not.toHaveBeenCalled()
})

it.each(["localhost", "127.0.0.1", "2130706433", "::1", "10.0.0.5", "rebind.markaz.uz"])(
  "never connects to the internal host %s",
  async (smtpHost) => {
    mocks.lookup.mockResolvedValue([{ address: "10.0.0.5", family: 4 }])

    const result = await connect({ smtpHost })

    expect(result.status).toBe(400)
    expect(result.error).toMatch(/lokal yoki ichki tarmoq manzili/)
    expect(mocks.createTransport).not.toHaveBeenCalled()
    expect(mocks.tx.channelAccount.create).not.toHaveBeenCalled()
  }
)

it("does not call an unknown host internal", async () => {
  mocks.lookup.mockRejectedValue(new Error("ENOTFOUND"))

  expect((await connect({ smtpHost: "smtp.yoq.uz" })).error).toMatch(/serverga ulanib bo'lmadi/)
})

it.each([
  [{ smtpPort: null }, /Port/],
  [{ smtpPort: 99999 }, /Port/],
  [{ replyTo: "bad" }, /Reply-to/],
])("names the wrong field for %j", async (body, message) => {
  const result = await connect(body)

  expect(result.status).toBe(400)
  expect(result.error).toMatch(message)
  expect(mocks.verify).not.toHaveBeenCalled()
})

it("leaves disconnected accounts out of the list", async () => {
  mocks.tx.channelAccount.findMany.mockResolvedValue([])

  await GET(new NextRequest("http://localhost/api/integrations/email/status"))

  expect(mocks.tx.channelAccount.findMany.mock.calls[0][0].where).toMatchObject({ workspaceId: "ws-1", status: { not: "disconnected" } })
})
