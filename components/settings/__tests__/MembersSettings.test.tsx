import type { ReactNode } from "react"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom"

import MembersSettings from "@/components/settings/MembersSettings"
import { api } from "@/lib/client/api"

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }))
vi.mock("sonner", () => ({ toast }))
const confirmAsync = vi.hoisted(() => vi.fn())
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirmDialog: () => ({ confirmAsync }) }))
// Radix Select jsdom'da ochilmaydi — native select bilan almashtiriladi.
vi.mock("@/components/ui/select", () => ({
  Select: ({ value, onValueChange, children }: { value: string; onValueChange: (value: string) => void; children: ReactNode }) => (
    <select value={value} onChange={(event) => onValueChange(event.target.value)}>{children}</select>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: ReactNode }) => <>{children}</>,
  SelectItem: ({ value, disabled, children }: { value: string; disabled?: boolean; children: ReactNode }) => (
    <option value={value} disabled={disabled}>{children}</option>
  ),
}))

const root = { id: "root", name: "Asosiy", type: "ROOT", parentId: null, isActive: true }
const branch = { id: "b-1", name: "Chilonzor", type: "BRANCH", parentId: "root", isActive: true }
const callCenter = { id: "d-call", name: "Call center", type: "DEPARTMENT", parentId: "root", isActive: true }
const sales = { id: "d-sales", name: "Sotuv", type: "DEPARTMENT", parentId: "root", isActive: true }
const archive = { id: "d-old", name: "Arxiv", type: "DEPARTMENT", parentId: "root", isActive: false }
const support = { id: "d-sup", name: "Qo'llab-quvvatlash", type: "DEPARTMENT", parentId: "b-1", isActive: true }

const operator = { id: "r-op", name: "Operator" }
const seller = { id: "r-sell", name: "Sotuvchi" }

const member = (id: string, orgUnit: object, customRole: object | null = operator, role = "custom") => ({
  id: `m-${id}`,
  role,
  customRole,
  branchId: null,
  departmentId: null,
  orgUnit,
  user: { id: `u-${id}`, email: `${id}@test.uz`, name: id },
})

let flatUnits: object[]
const request = vi.spyOn(api, "request")

/** Qatordagi tanlovlar: rol va bo'lim */
async function rowSelects(id: string) {
  const row = (await screen.findByText(`${id}@test.uz`)).closest("tr") as HTMLElement
  const [role, department] = within(row).getAllByRole("combobox") as HTMLSelectElement[]
  return { row, role, department }
}
const labels = (select: HTMLSelectElement) => Array.from(select.options, (option) => option.text)
const lastBody = () => JSON.parse(String(request.mock.calls.at(-1)?.[1]?.body))

describe("MembersSettings", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    flatUnits = [root, branch, callCenter, sales, archive, support]
    request.mockResolvedValue({} as never)
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/me") return Response.json({ user: { id: "u-men" }, membership: { role: "admin" } })
        if (url === "/api/me/permissions") return Response.json({ permissions: {} })
        if (url.startsWith("/api/roles")) return Response.json({ roles: [operator, seller] })
        if (url === "/api/org-structure") return Response.json({ flatUnits })
        return Response.json({
          members: [
            member("men", root, null, "admin"),
            member("bosh", root),
            member("sotuv", sales),
            member("arxiv", archive),
            member("filial", branch, null),
          ],
        })
      })
    )
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it("rol o'zgarganda faqat bo'limi yo'q xodimni mos bo'limga biriktiradi", async () => {
    render(<MembersSettings />)

    fireEvent.change((await rowSelects("sotuv")).role, { target: { value: "role:r-sell" } })
    await waitFor(() => expect(request).toHaveBeenCalledTimes(1))
    expect(lastBody()).toEqual({ memberId: "m-sotuv", role: { type: "custom", customRoleId: "r-sell" } })

    fireEvent.change((await rowSelects("bosh")).role, { target: { value: "role:r-sell" } })
    await waitFor(() => expect(request).toHaveBeenCalledTimes(2))
    expect(lastBody()).toMatchObject({ memberId: "m-bosh", orgUnitId: "d-sales" })
  })

  it("bir xil nomli bo'lim bir nechta filialda bo'lsa, o'zicha tanlamaydi", async () => {
    flatUnits = [...flatUnits, { ...sales, id: "d-sales-2", parentId: "b-1" }]
    render(<MembersSettings />)

    fireEvent.change((await rowSelects("bosh")).role, { target: { value: "role:r-sell" } })
    await waitFor(() => expect(request).toHaveBeenCalledTimes(1))
    expect(lastBody()).not.toHaveProperty("orgUnitId")
  })

  it("filial tanlovda bor, faol bo'lmagan bo'lim faqat o'zidagi xodimda ko'rinadi", async () => {
    render(<MembersSettings />)

    const main = (await rowSelects("bosh")).department
    await waitFor(() => expect(labels(main)).toContain("Chilonzor (filial)"))
    expect(labels(main)).toContain("Qo'llab-quvvatlash (Chilonzor)")
    expect(labels(main)).not.toContain("Arxiv")

    expect((await rowSelects("arxiv")).department).toHaveValue("d-old")
    expect((await rowSelects("filial")).department).toHaveValue("b-1")
  })

  it("'Rol biriktirilmagan' faqat rolsiz xodimda, tanlab bo'lmaydigan holda chiqadi", async () => {
    render(<MembersSettings />)

    expect(labels((await rowSelects("bosh")).role)).not.toContain("Rol biriktirilmagan")
    const { row } = await rowSelects("filial")
    expect(within(row).getByRole("option", { name: "Rol biriktirilmagan" })).toBeDisabled()
  })

  it("o'zini olib tashlash tugmasini ko'rsatmaydi", async () => {
    render(<MembersSettings />)

    const other = await rowSelects("bosh")
    await waitFor(() => expect(within(other.row).queryByRole("button")).not.toBeNull())
    expect(within((await rowSelects("men")).row).queryByRole("button")).toBeNull()
  })

  it("Admin rolini faqat tasdiqdan keyin beradi", async () => {
    render(<MembersSettings />)

    confirmAsync.mockResolvedValueOnce(false)
    fireEvent.change((await rowSelects("bosh")).role, { target: { value: "admin" } })
    await waitFor(() => expect(confirmAsync).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining("bosh") })))
    expect(request).not.toHaveBeenCalled()

    confirmAsync.mockResolvedValueOnce(true)
    fireEvent.change((await rowSelects("bosh")).role, { target: { value: "admin" } })
    await waitFor(() => expect(toast.success).toHaveBeenCalled())
    expect(lastBody()).toEqual({ memberId: "m-bosh", role: { type: "admin" } })
  })

  it("ro'yxat yuklanmasa jamoani bo'sh deb ko'rsatmaydi va qayta urinish mumkin", async () => {
    const respond = vi.mocked(fetch).getMockImplementation()!
    vi.mocked(fetch).mockImplementation(async (url, init) =>
      url === "/api/settings/workspace/members" ? Response.json({ error: "Server xatosi" }, { status: 500 }) : respond(url, init)
    )
    render(<MembersSettings />)

    expect(await screen.findByRole("alert")).toHaveTextContent("Server xatosi")
    expect(screen.queryByText("A'zolar topilmadi.")).toBeNull()
    expect(screen.queryByText(/ta a'zo/)).toBeNull()

    vi.mocked(fetch).mockImplementation(respond)
    fireEvent.click(screen.getByRole("button", { name: "Qayta urinish" }))
    expect(await screen.findByText("bosh@test.uz")).toBeInTheDocument()
    expect(screen.queryByRole("alert")).toBeNull()
  })

  it("taklifdan keyin bo'lim yana tanlangan rolga mos bo'ladi", async () => {
    render(<MembersSettings />)
    await rowSelects("bosh")
    const [role, department] = screen.getAllByRole("combobox") as HTMLSelectElement[]
    // Birinchi rol (Operator) o'zi tanlanadi — bo'lim ham unga mos bo'lishi kerak
    await waitFor(() => expect(department).toHaveValue("d-call"))

    fireEvent.change(role, { target: { value: "role:r-sell" } })
    expect(department).toHaveValue("d-sales")
    fireEvent.change(department, { target: { value: "none" } })
    fireEvent.change(screen.getByLabelText("Email manzili"), { target: { value: "yangi@test.uz" } })
    fireEvent.click(screen.getByRole("button", { name: /taklif/i }))

    await waitFor(() => expect(toast.success).toHaveBeenCalled())
    expect(JSON.parse(String(request.mock.calls[0][1]?.body))).toMatchObject({
      role: { customRoleId: "r-sell" },
      orgUnitId: null,
    })
    await waitFor(() => expect(role).toHaveValue("role:r-op"))
    expect(department).toHaveValue("d-call")
  })

  it("rol yaratilmasa oyna va kiritilgan nom saqlanadi", async () => {
    request.mockRejectedValue(new Error("Bunday rol bor"))
    render(<MembersSettings />)

    fireEvent.change((await rowSelects("bosh")).role, { target: { value: "__new_role__" } })
    const dialog = await screen.findByRole("dialog")
    const name = within(dialog).getByPlaceholderText("Masalan: operator")
    fireEvent.change(name, { target: { value: "Kassir" } })
    fireEvent.click(within(dialog).getByRole("button", { name: /yaratish|saqlash/i }))

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Bunday rol bor"))
    expect(screen.getByRole("dialog")).toBeInTheDocument()
    expect(name).toHaveValue("Kassir")
  })
})
