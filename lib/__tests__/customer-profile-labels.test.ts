import { expect, it, vi } from "vitest"

const { findFirst, findValues, findStages } = vi.hoisted(() => ({
  findFirst: vi.fn(),
  findValues: vi.fn(),
  findStages: vi.fn(),
}))

vi.mock("@/lib/server/db", () => ({
  prisma: {
    contact: { findFirst },
    customFieldValue: { findMany: findValues },
    stage: { findMany: findStages },
    message: { findMany: vi.fn(async () => []), count: vi.fn(async () => 0) },
  },
}))
vi.mock("@/lib/server/permissions", () => ({ hasPermissionForAuth: vi.fn(), hasResourceActionForAuth: vi.fn() }))

import { getCustomerProfileForContact } from "@/lib/server/customer-profile"

const date = new Date("2026-05-01T00:00:00.000Z")
const lead = (id: string, status: string) => ({ id, status, createdAt: date, statusChangedAt: date })

it("returns readable stage names and a plain date instead of internal codes", async () => {
  findStages.mockResolvedValue([{ id: "stage-cuid", name: "Hujjat kutilmoqda" }])
  findValues.mockResolvedValue([
    {
      id: "v1",
      entityId: "c1",
      entityType: "contact",
      valueString: null,
      valueNumber: null,
      valueBool: null,
      valueDate: date,
      valueJson: null,
      createdAt: date,
      field: { label: "Pasport muddati", type: "date" },
    },
  ])
  findFirst.mockResolvedValue({
    id: "c1",
    name: "Mijoz",
    createdAt: date,
    archivedAt: null,
    identities: [],
    crmDocuments: [],
    calls: [],
    deals: [],
    leads: [lead("l1", "stage-cuid"), lead("l2", "NEW"), lead("l3", "removed")],
    applications: [],
    // Ro'yxat 25/50 ta bilan cheklangan, jami son undan ko'p bo'lishi mumkin
    _count: { crmDocuments: 0, calls: 120, leads: 30, deals: 0, applications: 0 },
  })

  const profile = await getCustomerProfileForContact("ws-1", "c1")

  expect(profile?.primaryStage).toBe("Hujjat kutilmoqda")
  expect(profile?.leads.map((row) => [row.status, row.statusLabel])).toEqual([
    ["stage-cuid", "Hujjat kutilmoqda"],
    ["NEW", "Yangi lid"],
    ["removed", "Noma'lum bosqich"],
  ])
  expect(profile?.customFields[0].value).toBe("2026-05-01")
  expect(profile?.stats).toMatchObject({ calls: 120, leads: 30 })

  findFirst.mockResolvedValue({
    ...(await findFirst()),
    leads: [],
    applications: [
      {
        id: "a1",
        status: "UNDER_REVIEW",
        createdAt: date,
        updatedAt: date,
        statusChangedAt: date,
        deal: null,
        _count: { payments: 0, deadlines: 0 },
      },
    ],
  })
  expect((await getCustomerProfileForContact("ws-1", "c1"))?.primaryStage).toBe("Tekshiruvda")
})
