import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ education: true }))

const rows = [
  { id: "st-1", key: "general", name: "Umumiy" },
  { id: "st-2", key: "university", name: "Universitet" },
  { id: "st-3", key: "visa", name: "Viza" },
  { id: "st-4", key: "kurs", name: "Kurs" },
]

vi.mock("@/lib/server/db", () => ({
  prisma: { serviceType: { createMany: vi.fn(), findMany: vi.fn(async () => rows) } },
}))
vi.mock("@/lib/server/workspace-settings", () => ({ isWorkspaceModuleEnabled: vi.fn(async () => mocks.education) }))

import { isServiceTypeHidden, listServiceTypes } from "@/lib/server/service-types"

describe("service types of a switched off module", () => {
  beforeEach(() => {
    mocks.education = true
  })

  it("offers the education service types only while the education module is on", async () => {
    expect((await listServiceTypes("ws-1")).map((item) => item.key)).toEqual(["general", "university", "visa", "kurs"])
    expect(await isServiceTypeHidden("ws-1", "visa")).toBe(false)

    mocks.education = false
    expect((await listServiceTypes("ws-1")).map((item) => item.key)).toEqual(["general", "kurs"])
    expect(await isServiceTypeHidden("ws-1", "visa")).toBe(true)
    expect(await isServiceTypeHidden("ws-1", "kurs")).toBe(false)
  })
})
