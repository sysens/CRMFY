import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  canEdit: vi.fn(),
  csrf: vi.fn(),
  findFirst: vi.fn(),
  findMany: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  fetch: vi.fn(),
}))

vi.mock("@/lib/server/auth", () => ({ getAuth: mocks.auth }))
vi.mock("@/lib/server/permissions", () => ({ hasIntegrationSettingsAccessForAuth: mocks.canEdit }))
vi.mock("@/lib/server/csrf", () => ({ validateCsrfToken: mocks.csrf }))
vi.mock("@/lib/server/contacts", async () => {
  const { normalizePhoneNumber } = await import("@/lib/shared/phone")
  return {
    getWorkspacePhoneCountry: async () => "UZ",
    normalizePhone: (phone: string, defaultCountry: string) => normalizePhoneNumber(phone, { defaultCountry }),
  }
})
vi.mock("@/lib/server/crypto", () => ({ encryptSecret: (value: string) => `encrypted:${value}` }))
vi.mock("@/lib/server/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock("@/lib/server/monitoring/activity-alerts", () => ({ notifyIntegrationActivity: vi.fn(async () => {}) }))
vi.mock("@/lib/server/db", () => ({
  prisma: {
    channelAccount: {
      findFirst: mocks.findFirst,
      findMany: mocks.findMany,
      create: mocks.create,
      update: mocks.update,
    },
  },
}))

import { POST } from "@/app/api/integrations/whatsapp/connect/route"

const NUMBER_ID = "106540352242922"
const TOKEN = "own-access-token-of-the-workspace"
const credentials = { phoneNumber: "+998901234567", phoneNumberId: NUMBER_ID, accessToken: TOKEN }
const auth = (isAdmin = false) => ({
  user: { id: "user-1", isAdmin },
  workspace: { id: "ws-1" },
  membership: { role: "admin" },
})
const meta = (status: number, body: unknown) => async () => Response.json(body, { status })

async function send(body: unknown) {
  const res = await POST(
    new NextRequest("http://localhost/api/integrations/whatsapp/connect", { method: "POST", body: JSON.stringify(body) })
  )
  return { status: res.status, body: await res.json() }
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal("fetch", mocks.fetch)
  vi.stubEnv("WHATSAPP_PHONE_NUMBER_ID", "")
  vi.stubEnv("WHATSAPP_ACCESS_TOKEN", "")
  mocks.auth.mockResolvedValue(auth())
  mocks.canEdit.mockResolvedValue(true)
  mocks.csrf.mockResolvedValue({ valid: true })
  mocks.findFirst.mockResolvedValue(null)
  mocks.findMany.mockResolvedValue([])
  mocks.create.mockResolvedValue({ id: "acc-1", name: "WhatsApp", status: "connected" })
  mocks.fetch.mockImplementation(meta(200, { id: NUMBER_ID, display_phone_number: "+998 90 123 45 67" }))
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

function expectNothingSaved() {
  expect(mocks.create).not.toHaveBeenCalled()
  expect(mocks.update).not.toHaveBeenCalled()
}

describe("access", () => {
  it.each([
    { name: "signed out", arrange: () => mocks.auth.mockResolvedValue(null), status: 401 },
    { name: "not allowed to edit integrations", arrange: () => mocks.canEdit.mockResolvedValue(false), status: 403 },
    { name: "sent without a CSRF token", arrange: () => mocks.csrf.mockResolvedValue({ valid: false }), status: 403 },
  ])("answers $status when $name", async ({ arrange, status }) => {
    arrange()
    expect((await send(credentials)).status).toBe(status)
    expectNothingSaved()
  })

  it("refuses a number id without its token", async () => {
    expect((await send({ ...credentials, accessToken: undefined })).status).toBe(400)
    expectNothingSaved()
  })
})

describe("phone number", () => {
  it("is refused when it is not a phone", async () => {
    const { status, body } = await send({ ...credentials, phoneNumber: "abcdef" })

    expect(status).toBe(400)
    expect(body.error).toBe("Telefon raqam noto'g'ri. Masalan: +998901234567")
    expect(mocks.fetch).not.toHaveBeenCalled()
    expectNothingSaved()
  })

  it("is saved in the international format", async () => {
    expect((await send({ ...credentials, phoneNumber: "90 123 45 67" })).status).toBe(200)
    expect(mocks.create.mock.calls[0][0].data.credentials).toMatchObject({ phoneNumber: "+998901234567" })
  })
})

describe("own number", () => {
  it("is saved once WhatsApp confirms that the token can read it", async () => {
    expect((await send(credentials)).status).toBe(200)

    const [url, init] = mocks.fetch.mock.calls[0]
    expect(url).toMatch(new RegExp(`^https://graph\\.facebook\\.com/v[\\d.]+/${NUMBER_ID}\\?`))
    expect(init.headers).toEqual({ Authorization: `Bearer ${TOKEN}` })
    expect(mocks.create.mock.calls[0][0].data).toMatchObject({
      workspaceId: "ws-1",
      externalId: NUMBER_ID,
      accessTokenEncrypted: `encrypted:${TOKEN}`,
      status: "connected",
    })
  })

  it("revives the earlier row of this workspace", async () => {
    mocks.findFirst.mockResolvedValue({ id: "acc-old", name: "Qabul", credentials: { integrationType: "cloud_api" } })
    mocks.update.mockResolvedValue({ id: "acc-old", name: "Qabul", status: "connected" })

    expect((await send(credentials)).status).toBe(200)
    expect(mocks.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "acc-old" },
        data: expect.objectContaining({ name: "Qabul", externalId: NUMBER_ID, disconnectedAt: null }),
      })
    )
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it.each([
    { name: "the token cannot read it", reply: meta(400, { error: { code: 100 } }), status: 400 },
    { name: "the token is wrong", reply: meta(401, { error: { code: 190 } }), status: 400 },
    { name: "only the id comes back", reply: meta(200, { id: NUMBER_ID }), status: 400 },
    { name: "another number comes back", reply: meta(200, { id: "1", display_phone_number: "+1" }), status: 400 },
    { name: "the answer is not JSON", reply: async () => new Response("<html>"), status: 400 },
    { name: "WhatsApp is down", reply: meta(503, {}), status: 502 },
    { name: "WhatsApp limits requests", reply: meta(429, {}), status: 502 },
    { name: "WhatsApp cannot be reached", reply: async () => { throw new TypeError("fetch failed") }, status: 502 },
  ])("is refused with $status when $name", async ({ reply, status }) => {
    mocks.fetch.mockImplementation(reply)
    expect((await send(credentials)).status).toBe(status)
    expectNothingSaved()
  })

  it("is refused while another workspace uses it", async () => {
    mocks.findMany.mockResolvedValue([{ externalId: NUMBER_ID, credentials: null }])
    expect((await send(credentials)).status).toBe(409)
    expect(mocks.fetch).not.toHaveBeenCalled()
    expectNothingSaved()
  })
})

describe("the number from the server settings", () => {
  beforeEach(() => {
    vi.stubEnv("WHATSAPP_PHONE_NUMBER_ID", "555000555000")
    vi.stubEnv("WHATSAPP_ACCESS_TOKEN", "server-token")
  })

  it("cannot be taken by a workspace admin", async () => {
    expect((await send({ phoneNumber: "+998901234567" })).status).toBe(400)
    expectNothingSaved()
  })

  it("can be attached by a platform admin", async () => {
    mocks.auth.mockResolvedValue(auth(true))

    expect((await send({ phoneNumber: "+998901234567" })).status).toBe(200)
    expect(mocks.create.mock.calls[0][0].data).toMatchObject({
      externalId: "555000555000",
      accessTokenEncrypted: "ENV_CONFIGURED",
    })
    expect(mocks.fetch).not.toHaveBeenCalled()
  })
})
