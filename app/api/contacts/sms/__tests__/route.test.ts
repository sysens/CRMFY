import { beforeEach, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  sendHttpsmsMessage: vi.fn(),
  createNotifications: vi.fn(async () => []),
  queueAdd: vi.fn(),
  redisStore: new Map<string, unknown>(),
}))

vi.mock("@/lib/server/auth", () => ({
  getAuth: vi.fn(async () => ({
    user: { id: "user-1", isAdmin: false },
    workspace: { id: "ws-1" },
    membership: { role: "admin" },
  })),
}))
vi.mock("@/lib/server/csrf", () => ({ validateCsrfToken: vi.fn(async () => ({ valid: true })) }))
vi.mock("@/lib/server/permissions", () => ({ hasPermissionForAuth: vi.fn(async () => true) }))
vi.mock("@/lib/server/crypto", () => ({ decryptSecret: vi.fn(() => "test-key") }))
vi.mock("@/lib/server/httpsms-client", () => ({ sendHttpsmsMessage: mocks.sendHttpsmsMessage }))
vi.mock("@/lib/server/notifications", () => ({ createNotifications: mocks.createNotifications }))
vi.mock("@/lib/server/automations/employee-alerts", () => ({
  getActiveHttpsmsAccount: vi.fn(async () => ({
    id: "sms-1",
    accessTokenEncrypted: "x",
    externalId: "+998900000000",
    credentials: null,
  })),
}))
vi.mock("@/lib/server/queue", () => ({ createQueue: () => ({ add: mocks.queueAdd }) }))
vi.mock("@/lib/server/redis", () => ({
  redis: {
    set: vi.fn(async (key: string, value: unknown) => {
      if (mocks.redisStore.has(key)) return null
      mocks.redisStore.set(key, value)
      return "OK"
    }),
    get: vi.fn(async (key: string) => mocks.redisStore.get(key) ?? null),
    del: vi.fn(async (key: string) => Number(mocks.redisStore.delete(key))),
  },
}))
vi.mock("@/lib/server/db", () => ({
  prisma: {
    channelAccount: {
      findFirst: vi.fn(async () => ({
        id: "sms-1",
        accessTokenEncrypted: "x",
        externalId: "+998900000000",
        credentials: null,
      })),
    },
    contact: { findMany: mocks.findMany },
  },
}))

import { getActiveHttpsmsAccount } from "@/lib/server/automations/employee-alerts"
import { processSmsBroadcastJob, type SmsBroadcastJob } from "@/lib/server/sms-broadcast"
import { POST } from "../route"

type Contact = { id: string; name: string | null; email: null; phone: string; identities: [] }

const contact = (id: string, name: string | null, phone: string): Contact => ({
  id,
  name,
  email: null,
  phone,
  identities: [],
})

const givenContacts = (contacts: Contact[]) =>
  mocks.findMany.mockImplementation(async ({ where }: { where: { id?: { in: string[] } } }) =>
    contacts.filter((row) => !where.id || where.id.in.includes(row.id))
  )

const send = (body: Record<string, unknown>) =>
  POST(
    new NextRequest("http://localhost:3000/api/contacts/sms", {
      method: "POST",
      body: JSON.stringify({ broadcastId: "broadcast-1", ...body }),
    })
  )

const queuedJobs = (): SmsBroadcastJob[] => mocks.queueAdd.mock.calls.map(([, job]) => job as SmsBroadcastJob)

/** Worker kabi: navbatga tushgan har bir jobni (davomi bilan) oxirigacha bajaradi */
async function runQueue() {
  for (let i = 0; i < queuedJobs().length; i += 1) await processSmsBroadcastJob(queuedJobs()[i])
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.redisStore.clear()
  mocks.queueAdd.mockResolvedValue(undefined)
  mocks.sendHttpsmsMessage.mockResolvedValue({ id: "sent" })
})

it("fills template variables separately for every recipient", async () => {
  givenContacts([contact("c-1", "O'ktam & Co", "+998901234567"), contact("c-2", null, "+998907654321")])

  const response = await send({ contactIds: ["c-1", "c-2"], text: "Salom {{contact.name}}!" })
  await runQueue()

  expect(response.status).toBe(202)
  expect(mocks.sendHttpsmsMessage.mock.calls.map(([input]) => [input.to, input.content])).toEqual([
    ["+998901234567", "Salom O'ktam & Co!"],
    ["+998907654321", "Salom !"],
  ])
})

it("accepts more than 200 chosen contacts in one broadcast", async () => {
  const chosen = Array.from({ length: 250 }, (_, i) => contact(`c-${i}`, null, `+998901${String(i).padStart(6, "0")}`))
  givenContacts(chosen)

  const response = await send({ contactIds: chosen.map((row) => row.id), text: "Aksiya" })

  expect(await response.json()).toEqual({ queuedCount: 250 })
})

it("sends one SMS per phone number and never repeats a broadcast that is submitted again", async () => {
  givenContacts([
    contact("c-1", "Ali", "+998901234567"),
    contact("c-2", "Ali (nusxa)", "+998 90 123 45 67"),
    contact("c-3", "Vali", "+998907654321"),
  ])

  const first = await send({ sendToAll: true, text: "Aksiya" })
  const repeated = await send({ sendToAll: true, text: "Aksiya" })
  await runQueue()
  // Worker o'rtada to'xtab, xuddi shu job qayta ishga tushsa
  await processSmsBroadcastJob(queuedJobs()[0])

  expect(await first.json()).toEqual({ queuedCount: 2 })
  expect(await repeated.json()).toEqual({ queuedCount: 2 })
  expect(mocks.queueAdd).toHaveBeenCalledTimes(1)
  expect(mocks.sendHttpsmsMessage.mock.calls.map(([input]) => input.to)).toEqual(["+998901234567", "+998907654321"])
})

it("works through a long list in parts and reports the failed numbers at the end", async () => {
  givenContacts(Array.from({ length: 45 }, (_, i) => contact(`c-${i}`, null, `+9989012345${String(i).padStart(2, "0")}`)))
  mocks.sendHttpsmsMessage.mockImplementation(async ({ to }: { to: string }) => {
    if (to === "+998901234544") throw new Error("rejected")
    return { id: "sent" }
  })

  await send({ sendToAll: true, text: "Aksiya" })
  await runQueue()

  expect(mocks.queueAdd).toHaveBeenCalledTimes(3)
  expect(mocks.sendHttpsmsMessage).toHaveBeenCalledTimes(45)
  expect(mocks.createNotifications).toHaveBeenCalledTimes(1)
  expect(mocks.createNotifications).toHaveBeenCalledWith([
    expect.objectContaining({
      userId: "user-1",
      body: "44 ta mijozga SMS yuborildi, 1 tasiga yuborilmadi: +998901234544. Sabab: rejected",
    }),
  ])
})

it("reports a customer as failed, not silently skipped, when sending breaks before the SMS leaves", async () => {
  givenContacts([contact("c-1", "Ali", "+998901234567"), contact("c-2", "Vali", "+998907654321")])
  vi.mocked(getActiveHttpsmsAccount).mockRejectedValueOnce(new Error("db down"))

  await send({ sendToAll: true, text: "Aksiya" })
  await runQueue()

  expect(mocks.createNotifications).toHaveBeenCalledWith([
    expect.objectContaining({ body: "1 ta mijozga SMS yuborildi, 1 tasiga yuborilmadi: +998901234567. Sabab: ichki xatolik" }),
  ])
})

it("lets the admin try again when the broadcast could not be queued", async () => {
  givenContacts([contact("c-1", "Ali", "+998901234567")])
  mocks.queueAdd.mockRejectedValueOnce(new Error("redis down"))

  expect((await send({ sendToAll: true, text: "Aksiya" })).status).toBe(503)
  expect((await send({ sendToAll: true, text: "Aksiya" })).status).toBe(202)
})
