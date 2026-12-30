import type { ReactNode } from "react"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom"

import CustomFieldsSettings from "@/components/settings/CustomFieldsSettings"

const mocks = vi.hoisted(() => ({ fetchWithCsrf: vi.fn(), confirmAsync: vi.fn() }))
vi.mock("@/lib/client/fetch-with-csrf", () => ({ fetchWithCsrf: mocks.fetchWithCsrf }))
vi.mock("@/lib/client/hooks/use-workspace-settings", () => ({ useWorkspaceSettings: () => ({ isEnabled: () => true }) }))
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirmDialog: () => ({ confirmAsync: mocks.confirmAsync }) }))
// Radix Select jsdom'da ochilmaydi — native select bilan almashtiriladi.
vi.mock("@/components/ui/select", () => ({
  Select: ({ value, onValueChange, children }: { value: string; onValueChange: (value: string) => void; children: ReactNode }) => (
    <select value={value} onChange={(event) => onValueChange(event.target.value)}>
      <option value="" />
      {children}
    </select>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: ReactNode }) => <>{children}</>,
  SelectItem: ({ value, children }: { value: string; children: ReactNode }) => <option value={value}>{children}</option>,
}))

const general = { id: "st-general", key: "general", name: "Umumiy", isSystem: true }
const university = { id: "st-university", key: "university", name: "Universitet", isSystem: true }
const field = (id: string, label: string, order: number) => ({
  id,
  label,
  order,
  key: id,
  entityType: "contact",
  type: "text",
  optionsJson: null,
  required: false,
  createdAt: "2026-01-01T00:00:00.000Z",
  serviceType: general,
})

const row = (label: string) => screen.getByDisplayValue(label).closest("tr") as HTMLElement
const createFormSelect = (label: string) =>
  screen
    .getAllByText(label, { selector: "label" })
    .map((element) => element.parentElement?.querySelector("select"))
    .at(-1) as HTMLSelectElement

describe("CustomFieldsSettings", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.fetchWithCsrf.mockImplementation(async () => Response.json({}))
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        Response.json(
          String(url).includes("service-types")
            ? { serviceTypes: [general, university] }
            : { definitions: [field("a", "Pasport", 0), field("b", "Manzil", 1)] }
        )
      )
    )
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it("bitta maydonni saqlash boshqa qatordagi saqlanmagan o'zgarishni yo'qotmaydi", async () => {
    render(<CustomFieldsSettings canEdit />)
    fireEvent.change(await screen.findByDisplayValue("Pasport"), { target: { value: "Pasport raqami" } })
    fireEvent.change(screen.getByDisplayValue("Manzil"), { target: { value: "Yashash manzili" } })
    fireEvent.click(within(row("Pasport raqami")).getByRole("button", { name: "Saqlash" }))

    // Server eski nomni qaytaradi: saqlangan qator qoralamasi tozalanadi, ikkinchisi qoladi
    expect(await screen.findByDisplayValue("Pasport")).toBeInTheDocument()
    expect(screen.getByDisplayValue("Yashash manzili")).toBeInTheDocument()
    expect(mocks.fetchWithCsrf).toHaveBeenCalledWith(
      "/api/custom-fields/definitions/a",
      expect.objectContaining({ method: "PATCH", body: JSON.stringify({ label: "Pasport raqami" }) })
    )
  })

  it("tasdiqlanmasa maydon va uning qiymatlarini o'chirmaydi", async () => {
    render(<CustomFieldsSettings canEdit />)
    await screen.findByDisplayValue("Pasport")

    mocks.confirmAsync.mockResolvedValueOnce(false)
    fireEvent.click(within(row("Pasport")).getByRole("button", { name: "O'chirish" }))
    await waitFor(() => expect(mocks.confirmAsync).toHaveBeenCalledTimes(1))
    expect(mocks.confirmAsync.mock.calls[0][0].message).toContain("Pasport")
    expect(mocks.fetchWithCsrf).not.toHaveBeenCalled()

    mocks.confirmAsync.mockResolvedValueOnce(true)
    fireEvent.click(within(row("Pasport")).getByRole("button", { name: "O'chirish" }))
    await waitFor(() =>
      expect(mocks.fetchWithCsrf).toHaveBeenCalledWith("/api/custom-fields/definitions/a", { method: "DELETE" })
    )
  })

  it("Universitet turi tanlanganda mos xizmat yo'nalishini qo'yadi", async () => {
    render(<CustomFieldsSettings canEdit />)
    await screen.findByDisplayValue("Pasport")
    expect(createFormSelect("Xizmat yo'nalishi")).toHaveValue("st-general")

    fireEvent.change(createFormSelect("Tur"), { target: { value: "university" } })
    expect(createFormSelect("Xizmat yo'nalishi")).toHaveValue("st-university")
  })
})
