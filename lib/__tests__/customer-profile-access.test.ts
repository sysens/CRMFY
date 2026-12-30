import { beforeEach, describe, expect, it, vi } from "vitest"

const { findFirst, findManyValues, findSipCalls, hasPermissionForAuth, hasResourceActionForAuth } = vi.hoisted(() => ({
  findFirst: vi.fn(),
  findSipCalls: vi.fn(),
  findManyValues: vi.fn(async () => []),
  hasPermissionForAuth: vi.fn(),
  hasResourceActionForAuth: vi.fn(),
}))

vi.mock("@/lib/server/db", () => ({
  prisma: {
    contact: { findFirst },
    customFieldValue: { findMany: findManyValues },
    message: { findMany: findSipCalls, count: vi.fn(async () => 2) },
  },
}))
vi.mock("@/lib/server/permissions", () => ({ hasPermissionForAuth, hasResourceActionForAuth }))

import { getCustomerProfileForContact } from "@/lib/server/customer-profile"
import { resolveCustomerProfileAccess } from "@/lib/server/customer-profile-record"
import type { AuthContext } from "@/lib/server/auth"

const auth = { user: { id: "user-1" }, workspace: { id: "ws-1" } } as unknown as AuthContext

function allow(...granted: string[]) {
  hasPermissionForAuth.mockImplementation(async (_auth: unknown, permission: string) => granted.includes(permission))
  hasResourceActionForAuth.mockImplementation(async (_auth: unknown, resource: string, action: string) =>
    granted.includes(`${resource}:${action}`)
  )
}

const contact = {
  id: "c1",
  name: "Mijoz",
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  archivedAt: null,
  identities: [],
  crmDocuments: [],
  leads: [],
  deals: [],
  applications: [],
  calls: [
    {
      id: "call-1",
      startedAt: new Date("2026-01-01T00:00:00.000Z"),
      recordingUrl: "https://pbx/rec.mp3",
      recordingUtelUrl: "https://utel/rec.mp3",
    },
  ],
  _count: { crmDocuments: 0, calls: 1, leads: 0, deals: 0, applications: 0 },
}

describe("customer profile access", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    findFirst.mockResolvedValue(contact)
    findSipCalls.mockResolvedValue([])
  })

  it("lists SIP and Sipuni calls together with Utel calls, newest first", async () => {
    const sipCall = {
      direction: "in",
      callType: "incoming",
      callDurationSeconds: 42,
      mediaUrl: "https://files.test/sip.mp3",
      conversation: { externalChatId: "+998901112233", channelAccount: { externalId: "+998712000000" } },
    }
    findSipCalls.mockResolvedValue([
      { ...sipCall, id: "sip-new", createdAt: new Date("2026-02-01T00:00:00.000Z") },
      {
        ...sipCall,
        id: "sip-old",
        callType: "missed",
        // Eski yozuv: jiringlash vaqti davomiylik bo'lib saqlangan
        callDurationSeconds: 20,
        createdAt: new Date("2025-12-01T00:00:00.000Z"),
      },
    ])

    const profile = await getCustomerProfileForContact("ws-1", "c1")

    expect(findSipCalls.mock.calls[0][0].where).toMatchObject({
      workspaceId: "ws-1",
      conversation: { contactId: "c1", channelAccount: { provider: "sip" } },
    })
    expect(profile?.calls.map((call) => call.id)).toEqual(["sip-new", "call-1", "sip-old"])
    expect(profile?.calls[0]).toMatchObject({
      direction: "incoming",
      status: "ended",
      callerNumber: "+998901112233",
      calledNumber: "+998712000000",
      conversationSeconds: 42,
      recordingUrl: "https://files.test/sip.mp3",
    })
    expect(profile?.calls[2]).toMatchObject({ status: "missed", conversationSeconds: 0, durationSeconds: 0 })
    expect(profile?.stats.calls).toBe(3)
  })

  it("hides deals, applications and recordings from a role without those permissions", async () => {
    allow("leads:view")
    const access = await resolveCustomerProfileAccess(auth, "ws-1")
    const profile = await getCustomerProfileForContact("ws-1", "c1", access)

    const { select } = findFirst.mock.calls[0][0]
    expect(select.deals.where).toEqual({ deletedAt: null, id: { in: [] } })
    expect(select.applications.where).toEqual({ id: { in: [] } })
    // Hisoblagich yashirin yozuvlar sonini oshkor qilmaydi
    for (const relation of ["deals", "leads", "applications", "crmDocuments"]) {
      expect(select._count.select[relation].where).toEqual(select[relation].where)
    }
    // Faqat o'z lidlari va saralangan egasiz lidlar
    expect(select.leads.where).toMatchObject({
      deletedAt: null,
      OR: [{ ownerId: "user-1" }, { ownerId: null, status: { notIn: expect.arrayContaining(["UNASSIGNED"]) } }],
    })
    expect(select.crmDocuments.where.AND[0]).toEqual({ OR: [{ dealId: null }, { deal: { id: { in: [] } } }] })
    expect(profile?.calls[0]).toMatchObject({ id: "call-1", recordingUrl: null, recordingUtelUrl: null })
  })

  it("limits deals to own ones without view_all and shows everything with it", async () => {
    allow("deals:view", "leads:view", "applications:view", "inbox:view")
    expect((await resolveCustomerProfileAccess(auth, "ws-1")).deals).toEqual({ ownerId: "user-1" })

    allow("deals:view", "deals:view_all", "leads:view", "leads:view_all", "applications:view", "inbox:view")
    const access = await resolveCustomerProfileAccess(auth, "ws-1")
    expect(access).toEqual({ deals: {}, leads: {}, applications: {}, recordings: true })
    const profile = await getCustomerProfileForContact("ws-1", "c1", access)
    expect(profile?.calls[0].recordingUrl).toBe("https://pbx/rec.mp3")
  })
})
