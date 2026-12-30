import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const db = vi.hoisted(() => ({ findMany: vi.fn(), update: vi.fn(), create: vi.fn() }))

vi.mock("@/lib/server/auth", () => ({
  getAuth: async () => ({ workspace: { id: "ws-1" }, user: { id: "admin-1" }, membership: { role: "admin" } }),
}))
vi.mock("@/lib/server/csrf", () => ({ validateCsrfToken: async () => ({ valid: true }) }))
vi.mock("@/lib/server/crypto", () => ({ encryptSecret: (value: string) => `enc:${value}` }))
vi.mock("@/lib/server/db", () => ({ prisma: { channelAccount: db } }))
vi.mock("@/lib/server/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock("@/lib/server/permissions", () => ({ hasIntegrationSettingsAccessForAuth: async () => true }))
vi.mock("@/lib/server/contacts", async () => {
  const { normalizePhoneNumber } = await import("@/lib/shared/phone")
  return {
    getWorkspacePhoneCountry: async () => "UZ",
    normalizePhone: (phone: string, defaultCountry: string) => normalizePhoneNumber(phone, { defaultCountry }),
  }
})

import { POST } from "@/app/api/integrations/httpsms/connect/route"

const fetchMock = vi.fn()

async function connect(body: Record<string, unknown>) {
  const response = await POST(
    new NextRequest("http://localhost/api/integrations/httpsms/connect", {
      method: "POST",
      body: JSON.stringify({ phoneNumber: "90 123 45 67", apiKey: "uk_1234567890", ...body }),
    })
  )
  return { status: response.status, error: (await response.json()).error as string | undefined }
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal("fetch", fetchMock)
  fetchMock.mockImplementation(async () => Response.json({ data: [{ phone_number: "+998901234567" }] }))
  db.findMany.mockResolvedValue([])
  const save = async ({ data }: { data: object }) => ({ id: "ca-1", ...data })
  db.create.mockImplementation(save)
  db.update.mockImplementation(save)
})

afterEach(() => vi.unstubAllGlobals())

it("saves the sender as an E.164 number that httpSMS knows", async () => {
  expect((await connect({})).status).toBe(200)

  const [url, init] = fetchMock.mock.calls[0]
  expect(new URL(url).searchParams.get("query")).toBe("+998901234567")
  expect(init.headers).toEqual({ "x-api-key": "uk_1234567890" })
  expect(db.create.mock.calls[0][0].data).toMatchObject({
    externalId: "+998901234567",
    credentials: { phoneNumber: "+998901234567" },
    status: "active",
  })
})

it("continues the account that was saved earlier in another number format", async () => {
  db.findMany.mockResolvedValue([{ id: "old", name: "SMS", externalId: "90 123 45 67" }])

  await connect({})

  expect(db.findMany.mock.calls[0][0].where.externalId.in).toContain("90 123 45 67")
  expect(db.create).not.toHaveBeenCalled()
  expect(db.update).toHaveBeenCalledWith(
    expect.objectContaining({ where: { id: "old" }, data: expect.objectContaining({ externalId: "+998901234567" }) })
  )
})

it.each([
  ["a wrong API key", () => new Response("{}", { status: 401 }), /API Key noto'g'ri/],
  ["a number of another httpSMS account", () => Response.json({ data: [{ phone_number: "+998900000000" }] }), /topilmadi/],
  ["an unreachable httpSMS", () => Promise.reject(new Error("timeout")), /bog'lanib bo'lmadi/],
])("saves nothing for %s", async (_name, respond, message) => {
  fetchMock.mockImplementation(async () => respond())

  const result = await connect({})

  expect(result.status).toBe(400)
  expect(result.error).toMatch(message)
  expect(db.create).not.toHaveBeenCalled()
})

it.each([
  [{ phoneNumber: "abcde" }, /Telefon raqam noto'g'ri/],
  [{ phoneNumber: "12345" }, /Telefon raqam noto'g'ri/],
  [{ apiKey: "short" }, /API Key/],
])("explains the wrong field for %j without calling httpSMS", async (body, message) => {
  const result = await connect(body)

  expect(result.status).toBe(400)
  expect(result.error).toMatch(message)
  expect(fetchMock).not.toHaveBeenCalled()
})
