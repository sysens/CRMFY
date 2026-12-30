import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({
  allowed: new Set<string>(),
  createAuditLog: vi.fn(),
  invalidateEntityCache: vi.fn(),
  requiredModules: [] as Array<string | undefined>,
  db: {
    contact: { findFirst: vi.fn(), findMany: vi.fn(), update: vi.fn() },
    application: { findFirst: vi.fn(), create: vi.fn() },
    university: { findFirst: vi.fn() },
    program: { findFirst: vi.fn() },
  },
}))

vi.mock("@/lib/server/api-handler", () => ({
  withAuth: (
    handler: (req: NextRequest, context: unknown, params?: { id: string }) => Promise<Response>,
    options?: { requiredModule?: string }
  ) => {
    mocks.requiredModules.push(options?.requiredModule)
    return (req: NextRequest, params?: { id: string }) =>
      handler(req, { user: { id: "officer" }, workspace: { id: "ws-1" }, db: mocks.db }, params)
  },
}))
// "Hujjatchi" roli: arizalar bor, contacts:view_all / contacts:edit_all yo'q
vi.mock("@/lib/server/permissions", () => ({
  hasResourceActionForAuth: vi.fn(async (_auth: unknown, resource: string, action: string) =>
    mocks.allowed.has(`${resource}:${action}`)
  ),
}))
vi.mock("@/lib/server/audit-logger", () => ({
  AuditAction: { CREATE: "CREATE", UPDATE: "UPDATE" },
  createAuditLog: mocks.createAuditLog,
}))
vi.mock("@/lib/server/db/cache", () => ({ invalidateEntityCache: mocks.invalidateEntityCache }))

import { GET as searchContacts } from "@/app/api/applications/contacts/route"
import { PATCH as saveRandevu } from "@/app/api/applications/[id]/randevu/route"
import { POST as createApplication } from "@/app/api/applications/route"

type Handler = (req: NextRequest, params?: { id: string }) => Promise<Response>

const search = (query: string) =>
  (searchContacts as unknown as Handler)(new NextRequest(`http://localhost/api/applications/contacts?${query}`))
const save = (body: unknown) =>
  (saveRandevu as unknown as Handler)(
    new NextRequest("http://localhost/api/applications/app-1/randevu", { method: "PATCH", body: JSON.stringify(body) }),
    { id: "app-1" }
  )

describe("documents officer works with contacts owned by other people", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.allowed = new Set(["applications:create", "applications:edit"])
    mocks.db.contact.findMany.mockResolvedValue([{ id: "c-1", name: "Ali", email: null, phone: "+998901112233" }])
    mocks.db.application.findFirst.mockResolvedValue({
      contact: { id: "c-1", randevuDocumentNumber: null, randevuEmail: null },
    })
  })

  it("finds any live contact of the workspace, whoever owns it", async () => {
    const response = await search("q=Ali")

    expect(response.status).toBe(200)
    expect((await response.json()).contacts).toHaveLength(1)
    const { where, select } = mocks.db.contact.findMany.mock.calls[0][0]
    expect(where).toMatchObject({ workspaceId: "ws-1", deletedAt: null, archivedAt: null })
    expect(where).not.toHaveProperty("ownerId")
    expect(Object.keys(select).sort()).toEqual(["email", "id", "name", "phone"])
  })

  it("rejects an empty search and roles that cannot create applications", async () => {
    expect((await search("q=%20")).status).toBe(400)
    mocks.allowed = new Set(["applications:view"])
    expect((await search("q=Ali")).status).toBe(403)
    expect(mocks.db.contact.findMany).not.toHaveBeenCalled()
  })

  it("saves only the randevu fields on the application's contact and audits the change", async () => {
    const response = await save({ randevuDocumentNumber: " AB123 ", randevuEmail: "a@b.uz", ownerId: "officer" })

    expect(response.status).toBe(200)
    expect(mocks.db.application.findFirst.mock.calls[0][0].where).toMatchObject({ id: "app-1", workspaceId: "ws-1" })
    expect(mocks.db.contact.update).toHaveBeenCalledWith({
      where: { id: "c-1" },
      data: { randevuDocumentNumber: "AB123", randevuEmail: "a@b.uz" },
    })
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ entityType: "contact", entityId: "c-1", userId: "officer" })
    )
    // contacts GET, randevu PATCH, applications GET va POST
    expect(mocks.requiredModules).toEqual(["education", "tr_residence", "education", "education"])
  })

  it("does not write without applications:edit or for an unknown application", async () => {
    mocks.db.application.findFirst.mockResolvedValue(null)
    expect((await save({ randevuEmail: "a@b.uz" })).status).toBe(404)
    mocks.allowed = new Set(["applications:view"])
    expect((await save({ randevuEmail: "a@b.uz" })).status).toBe(403)
    expect(mocks.db.contact.update).not.toHaveBeenCalled()
  })

  it("opens a new application only for an active university and program", async () => {
    const id = "cmy967yrw02k9k4v6uqzy8uqt"
    const create = () =>
      (createApplication as unknown as Handler)(
        new NextRequest("http://localhost/api/applications", {
          method: "POST",
          body: JSON.stringify({ contactId: id, universityId: id, programId: id }),
        })
      )
    mocks.db.contact.findFirst.mockResolvedValue({ id })
    mocks.db.application.findFirst.mockResolvedValue(null)
    mocks.db.application.create.mockResolvedValue({ id: "app-2" })

    mocks.db.university.findFirst.mockResolvedValue({ id, isActive: false })
    mocks.db.program.findFirst.mockResolvedValue({ id, isActive: true })
    expect(await (await create()).json()).toMatchObject({ error: "Tanlangan universitet faol emas" })

    mocks.db.university.findFirst.mockResolvedValue({ id, isActive: true })
    mocks.db.program.findFirst.mockResolvedValue({ id, isActive: false })
    const rejected = await create()
    expect(rejected.status).toBe(400)
    expect(await rejected.json()).toMatchObject({ error: "Tanlangan dastur faol emas" })
    expect(mocks.db.application.create).not.toHaveBeenCalled()

    mocks.db.program.findFirst.mockResolvedValue({ id, isActive: true })
    expect((await create()).status).toBe(201)
  })
})
