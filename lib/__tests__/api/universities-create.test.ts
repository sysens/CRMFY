import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const tx = vi.hoisted(() => ({
  university: { findFirst: vi.fn(), create: vi.fn() },
  faculty: { create: vi.fn() },
  program: { create: vi.fn() },
}))

const auth = { user: { id: "user-1" }, workspace: { id: "ws-1" }, membership: { role: "admin" } }

vi.mock("@/lib/server/api-handler", () => ({
  withAuth: (handler: (req: NextRequest, context: unknown) => Promise<Response>) => (req: NextRequest) =>
    handler(req, auth),
}))
vi.mock("@/lib/server/permissions", () => ({ hasResourceActionForAuth: vi.fn(async () => true) }))
vi.mock("@/lib/server/cache/workspace-cache", () => ({
  invalidateUniversitiesCache: vi.fn(),
  getCachedUniversities: vi.fn(),
}))
vi.mock("@/lib/server/custom-fields", () => ({
  CustomFieldValidationError: class extends Error {},
  assertRequiredCustomFields: vi.fn(),
  getCustomFieldValidationMessage: vi.fn(),
  upsertCustomFieldValues: vi.fn(),
}))
vi.mock("@/lib/server/program-degrees", () => ({
  assertProgramDegreeExists: vi.fn(async (_workspaceId: string, degree: string) => degree),
  getProgramDegreeErrorMessage: vi.fn(),
}))
vi.mock("@/lib/server/universities", () => ({
  serializeUniversityListWithMetrics: vi.fn(),
  serializeUniversityWithMetrics: vi.fn((university: unknown) => university),
}))
vi.mock("@/lib/server/db", () => ({
  prisma: {
    $transaction: vi.fn(async (run: (client: unknown) => Promise<unknown>) => run(tx)),
    university: { findFirst: vi.fn(async () => ({ id: "uni-1" })) },
  },
}))

import { POST } from "@/app/api/universities/route"

describe("POST /api/universities", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    tx.university.findFirst.mockResolvedValue(null)
    tx.university.create.mockResolvedValue({ id: "uni-1" })
    tx.faculty.create.mockImplementation(async ({ data }: { data: { name: string } }) => ({
      id: `faculty-${data.name}`,
      name: data.name,
    }))
  })

  it("accepts programs with and without a faculty, as the create dialog sends them", async () => {
    const response = await (POST as unknown as (req: NextRequest) => Promise<Response>)(
      new NextRequest("http://localhost/api/universities", {
        method: "POST",
        body: JSON.stringify({
          name: "Istanbul University",
          programs: [
            { name: "Medicine", facultyName: null, degree: "Bachelor" },
            { name: "Law", facultyName: "Law Faculty", degree: "Bachelor" },
          ],
        }),
      })
    )

    expect(response.status).toBeLessThan(300)
    const created = tx.program.create.mock.calls.map(([args]) => [args.data.name, args.data.facultyId])
    expect(created).toEqual([
      ["Medicine", null],
      ["Law", "faculty-Law Faculty"],
    ])
  })

  it("keeps the faculty of a program that spells its name in another case", async () => {
    await (POST as unknown as (req: NextRequest) => Promise<Response>)(
      new NextRequest("http://localhost/api/universities", {
        method: "POST",
        body: JSON.stringify({
          name: "Istanbul University",
          faculties: [{ name: "Law" }, { name: "law" }],
          programs: [{ name: "Civil law", facultyName: "law", degree: "Bachelor" }],
        }),
      })
    )

    expect(tx.faculty.create).toHaveBeenCalledTimes(1)
    expect(tx.program.create.mock.calls[0][0].data.facultyId).toBe("faculty-Law")
  })

  it("refuses a website that is not an http link", async () => {
    const response = await (POST as unknown as (req: NextRequest) => Promise<Response>)(
      new NextRequest("http://localhost/api/universities", {
        method: "POST",
        body: JSON.stringify({ name: "Istanbul University", website: "javascript:alert(1)" }),
      })
    )

    expect(response.status).toBe(400)
    expect(await response.text()).toContain("Veb-sayt: to'liq havola kiriting")
    expect(tx.university.create).not.toHaveBeenCalled()
  })
})
