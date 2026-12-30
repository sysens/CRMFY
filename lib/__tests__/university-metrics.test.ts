import { describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ groupBy: vi.fn() }))

vi.mock("@/lib/server/db", () => ({ prisma: { application: { groupBy: mocks.groupBy } } }))
vi.mock("@/lib/server/storage", () => ({ normalizePublicFileUrl: (url: string | null) => url }))
vi.mock("@/lib/server/serialization", () => ({
  serializeEntitiesWithCustomFields: vi.fn(),
  serializeEntityWithCustomFields: (_type: string, _workspaceId: string, find: () => Promise<unknown>) => find(),
}))

import { serializeUniversityWithMetrics } from "@/lib/server/universities"

describe("serializeUniversityWithMetrics", () => {
  it("returns the application count the list row needs after an edit", async () => {
    mocks.groupBy.mockResolvedValue([
      { contactId: "c-1", _count: { _all: 2 } },
      { contactId: "c-2", _count: { _all: 1 } },
    ])

    const university = await serializeUniversityWithMetrics("ws-1", async () => ({ id: "u-1" }))

    expect(university).toMatchObject({ _count: { applications: 3 }, uniqueStudentCount: 2 })
    expect(mocks.groupBy.mock.calls[0][0].where).toMatchObject({ workspaceId: "ws-1", universityId: "u-1" })
  })
})
