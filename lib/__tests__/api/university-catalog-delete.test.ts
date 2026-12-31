import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { z } from "zod"

const db = vi.hoisted(() => ({
  $transaction: vi.fn(),
  university: { findFirst: vi.fn(async () => ({ id: "uni-1" })), delete: vi.fn() },
  program: { findMany: vi.fn(), deleteMany: vi.fn() },
  customFieldValue: { deleteMany: vi.fn() },
  application: { count: vi.fn() },
  contact: { count: vi.fn() },
  lead: { count: vi.fn() },
  deal: { count: vi.fn() },
}))

vi.mock("@/lib/server/api-handler", () => ({
  withAuth: (handler: (req: NextRequest, context: unknown, params?: unknown) => Promise<Response>) =>
    (req: NextRequest, params?: unknown) =>
      handler(req, { user: { id: "user-1" }, workspace: { id: "ws-1" }, membership: { role: "admin" } }, params),
}))
vi.mock("@/lib/server/permissions", () => ({ hasResourceActionForAuth: vi.fn(async () => true) }))
vi.mock("@/lib/server/cache/workspace-cache", () => ({
  invalidateUniversitiesCache: vi.fn(),
  getCachedUniversities: vi.fn(),
}))
vi.mock("@/lib/server/db", () => ({ prisma: db }))

import { DELETE as deleteUniversity } from "@/app/api/universities/[id]/route"
import { describeCatalogValidationError, tuitionFeeSchema } from "@/lib/server/university-catalog"
import { deleteProgramGroup } from "@/lib/server/university-program-groups"

const remove = () =>
  (deleteUniversity as unknown as (req: NextRequest, params: { id: string }) => Promise<Response>)(
    new NextRequest("http://localhost/api/universities/uni-1", { method: "DELETE" }),
    { id: "uni-1" }
  )

describe("deleting universities and programs that records point to", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    db.$transaction.mockImplementation(async (run: unknown) =>
      typeof run === "function" ? (run as (tx: unknown) => Promise<unknown>)(db) : undefined
    )
    for (const model of [db.application, db.contact, db.lead, db.deal]) model.count.mockResolvedValue(0)
  })

  it("names what still uses the university and deletes nothing", async () => {
    db.application.count.mockResolvedValue(2)
    db.lead.count.mockResolvedValue(1)

    const response = await remove()

    expect(response.status).toBe(400)
    expect((await response.json()).error).toContain("Universitetni o'chirib bo'lmaydi: unga 2 ta ariza, 1 ta lid bog'langan")
    expect(db.$transaction).not.toHaveBeenCalled()
    // Fakultet yoki dastur orqali bog'langan yozuv ham bazada o'chirishni to'xtatadi
    expect(db.lead.count).toHaveBeenCalledWith({
      where: {
        workspaceId: "ws-1",
        OR: [{ universityId: "uni-1" }, { faculty: { universityId: "uni-1" } }, { program: { universityId: "uni-1" } }],
      },
    })
  })

  it("deletes an unused university", async () => {
    expect((await remove()).status).toBe(200)
    expect(db.$transaction).toHaveBeenCalledTimes(1)
  })

  it("does not delete a program group while a contact uses one of its programs", async () => {
    db.program.findMany.mockResolvedValue([{ id: "p-1", degree: "Bakalavr" }])
    db.contact.count.mockResolvedValue(1)

    await expect(
      deleteProgramGroup({
        workspaceId: "ws-1",
        universityId: "uni-1",
        representativeProgramId: "p-1",
        payload: { sourceProgramIds: ["p-1"] },
      })
    ).rejects.toThrow("Dasturni (Bakalavr) o'chirib bo'lmaydi: unga 1 ta kontakt bog'langan")
    expect(db.program.deleteMany).not.toHaveBeenCalled()
  })
})

describe("describeCatalogValidationError", () => {
  const schema = z.object({
    name: z.string().min(2),
    website: z.string().url().optional(),
    programs: z.array(z.object({ name: z.string().min(2), tuitionFee: tuitionFeeSchema })).default([]),
  })
  const describeInput = (input: unknown) => {
    const parsed = schema.safeParse(input)
    return parsed.success ? null : describeCatalogValidationError(parsed.error)
  }

  it("says which field is wrong and why", () => {
    expect(describeInput({ name: "A" })).toBe("Nomi: kamida 2 ta belgi kiriting")
    expect(describeInput({ name: "Ankara", website: "ankara.edu" })).toBe(
      "Veb-sayt: to'liq havola kiriting (masalan, https://example.com)"
    )
    expect(describeInput({ name: "Ankara", programs: [{ name: "Tibbiyot" }, { name: "H" }] })).toBe(
      "2-dastur, Nomi: kamida 2 ta belgi kiriting"
    )
    expect(describeInput(null)).toBe("So'rov ma'lumotlari noto'g'ri")
  })

  it("stops a fee that does not fit the database column", () => {
    expect(describeInput({ name: "Ankara", programs: [{ name: "Tibbiyot", tuitionFee: 2_147_483_648 }] })).toBe(
      "1-dastur, To'lov: 2147483647 dan oshmasin"
    )
  })

  it("asks for a whole number when the fee has a fraction", () => {
    expect(describeInput({ name: "Ankara", programs: [{ name: "Tibbiyot", tuitionFee: 5000.5 }] })).toBe(
      "1-dastur, To'lov: butun son kiriting"
    )
  })
})
