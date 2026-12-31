import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom"

import OrgStructureSettings from "@/components/settings/OrgStructureSettings"
import { api } from "@/lib/client/api"

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
const confirmAsync = vi.hoisted(() => vi.fn())
vi.mock("sonner", () => ({ toast }))
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirmDialog: () => ({ confirmAsync }) }))

// Server javobidagi kabi: filial id'si faqat filialning o'zida, bo'limda null
const unit = (id: string, type: string, parentId: string | null, branchId: string | null, address: string | null = null) => ({
  id,
  type,
  name: id,
  parentId,
  managerUserId: null,
  manager: null,
  sortOrder: 0,
  isActive: true,
  address,
  compatibility: { branchId, departmentId: null },
  children: [] as unknown[],
})
const department = unit("Sotuv", "DEPARTMENT", "Chilonzor", null)
const branch = { ...unit("Chilonzor", "BRANCH", "Asosiy", "branch-1", "Bunyodkor 1"), children: [department] }
const root = { ...unit("Asosiy", "ROOT", null, null), children: [branch] }

const request = vi.spyOn(api, "request")

/** Daraxtdagi tuzilma qatorining [tahrirlash, o'chirish] tugmalari */
async function rowButtons(name: string) {
  let element: HTMLElement | null = await screen.findByText(name)
  while (element && element.querySelectorAll("button").length < 2) element = element.parentElement
  return Array.from(element!.querySelectorAll("button")).slice(-2)
}

describe("OrgStructureSettings", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    request.mockResolvedValue({} as never)
    confirmAsync.mockResolvedValue(true)
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ units: [root], flatUnits: [root, branch, department], members: [] }))
    )
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  const save = async (name: string) => {
    const buttons = await rowButtons(name)
    fireEvent.click(buttons[0])
    const dialog = await screen.findByRole("dialog")
    const submit = Array.from(dialog.querySelectorAll("button")).find((button) => /saqlash/i.test(button.textContent ?? ""))!
    fireEvent.click(submit)
    await waitFor(() => expect(request).toHaveBeenCalled())
    return JSON.parse(String(request.mock.calls[0][1]?.body))
  }

  it("bo'limni tahrirlash uni filialidan chiqarib yubormaydi", async () => {
    render(<OrgStructureSettings defaultView="departments" />)
    expect(await save("Sotuv")).toMatchObject({ type: "DEPARTMENT", branchId: "branch-1" })
  })

  it("filialni tahrirlash manzilini o'chirmaydi va filial haqida xabar beradi", async () => {
    render(<OrgStructureSettings defaultView="departments" />)
    expect(await save("Chilonzor")).toMatchObject({ type: "BRANCH", address: "Bunyodkor 1" })
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(expect.stringMatching(/^Filial/)))
  })

  it("faqat ko'rish huquqida yaratish, tahrirlash va o'chirish tugmalari chiqmaydi", async () => {
    render(<OrgStructureSettings defaultView="departments" canEdit={false} />)
    expect(await screen.findByText("Sotuv")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /Yangi bo'lim|tahrirlash|o'chirish/ })).not.toBeInTheDocument()
    expect(screen.getByText(/Sozlamalarni tahrirlash/)).toBeInTheDocument()

    cleanup()
    render(<OrgStructureSettings defaultView="departments" />)
    expect(await screen.findByRole("button", { name: "Sotuv: tahrirlash" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Sotuv: o'chirish" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Yangi bo'lim" })).toBeInTheDocument()
  })

  it("filiallar sahifasida bo'limni o'chirish oynasi bo'lim haqida so'raydi", async () => {
    render(<OrgStructureSettings defaultView="branches" />)
    fireEvent.click((await rowButtons("Sotuv"))[1])
    await waitFor(() => expect(confirmAsync).toHaveBeenCalledWith(expect.objectContaining({ title: expect.stringMatching(/bo'lim/i) })))
  })

  it("tab almashganda yana yuklanish ko'rinadi va ma'lumot bir marta qayta so'raladi", async () => {
    const { rerender } = render(<OrgStructureSettings defaultView="branches" />)
    await screen.findByText("Sotuv")
    expect(fetch).toHaveBeenCalledTimes(1)

    rerender(<OrgStructureSettings defaultView="departments" />)
    expect(screen.queryByText("Sotuv")).not.toBeInTheDocument()
    expect(await screen.findByText("Sotuv")).toBeInTheDocument()
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})
