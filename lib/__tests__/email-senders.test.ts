import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  createTransport: vi.fn(),
  sendMail: vi.fn(async (_letter: Record<string, unknown>) => undefined),
  resendSend: vi.fn(async (_letter: Record<string, unknown>, _options?: { signal?: AbortSignal }) => ({ error: null })),
  credentials: {} as Record<string, unknown>,
}))

vi.mock("node:dns/promises", () => {
  const lookup = async () => [{ address: "8.8.8.8", family: 4 }]
  return { default: { lookup }, lookup }
})
vi.mock("nodemailer", () => ({ default: { createTransport: mocks.createTransport } }))
vi.mock("resend", () => ({
  Resend: class {
    emails = { send: mocks.resendSend }
  },
}))
vi.mock("@/lib/server/crypto", () => ({ decryptSecret: (value: string) => value }))
vi.mock("@/lib/server/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock("@/lib/server/db", () => ({
  prisma: {
    channelAccount: {
      findFirst: async () => ({
        id: "ca-1",
        workspaceId: "ws-1",
        name: "Pochta",
        status: "active",
        accessTokenEncrypted: JSON.stringify({ username: "u", password: "p" }),
        credentials: mocks.credentials,
      }),
    },
  },
}))

import { sendEmail } from "@/lib/server/email"
import { sendWorkspaceEmail } from "@/lib/server/workspace-email"

describe("company mailbox", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.createTransport.mockReturnValue({ sendMail: mocks.sendMail })
    mocks.credentials = { smtpHost: "smtp.markaz.uz", smtpPort: 587, secure: false, fromEmail: "info@markaz.uz", fromName: "O'quv \\" }
  })

  it("never waits for a silent server longer than half a minute and never sends the password unencrypted", async () => {
    await sendWorkspaceEmail({ workspaceId: "ws-1", to: "a@b.uz", html: "<p>Salom</p>" })
    mocks.credentials.secure = true
    await sendWorkspaceEmail({ workspaceId: "ws-1", to: "a@b.uz", html: "<p>Salom</p>" })

    const [plainPort, sslPort] = mocks.createTransport.mock.calls.map(([options]) => options)
    for (const timeout of ["dnsTimeout", "connectionTimeout", "greetingTimeout", "socketTimeout"]) {
      expect(plainPort[timeout]).toBeLessThanOrEqual(30_000)
    }
    expect(plainPort.requireTLS).toBe(true)
    expect(sslPort.requireTLS).toBe(false)
  })

  it("explains why a mailbox without encryption stopped sending", async () => {
    mocks.sendMail.mockRejectedValueOnce(Object.assign(new Error("STARTTLS is required"), { code: "ETLS" }))

    const result = await sendWorkspaceEmail({ workspaceId: "ws-1", to: "a@b.uz", html: "<p>Salom</p>" })

    expect(result.error).toMatch(/shifrlangan ulanishni qo'llamaydi/)
  })

  it("passes any sender name safely and leaves out a text version that would show HTML code", async () => {
    const result = await sendWorkspaceEmail({ workspaceId: "ws-1", to: "a@b.uz", html: "<p>Salom</p>" })

    expect(result.success).toBe(true)
    expect(mocks.sendMail.mock.calls[0][0]).toMatchObject({
      from: { name: "O'quv \\", address: "info@markaz.uz" },
      html: "<p>Salom</p>",
      text: undefined,
    })
  })
})

it("limits the wait for the system mail provider and lets it build the text version", async () => {
  vi.stubEnv("RESEND_API_KEY", "key")
  vi.stubEnv("RESEND_FROM", "crm@crmfy.uz")

  expect(await sendEmail({ to: "a@b.uz", html: "<p>Salom</p>" })).toEqual({ success: true })
  vi.unstubAllEnvs()

  const [letter, options] = mocks.resendSend.mock.calls[0]
  expect(letter.text).toBeUndefined()
  expect(options?.signal).toBeInstanceOf(AbortSignal)
})
