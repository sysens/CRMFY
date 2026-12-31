import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react"
import "@testing-library/jest-dom"
import { SWRConfig } from "swr"

const { request, toast } = vi.hoisted(() => ({
  request: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() },
}))

vi.mock("sonner", () => ({ toast }))
vi.mock("@/lib/client/api", () => {
  class ApiError extends Error {}
  return { api: { request }, ApiError }
})
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirmDialog: () => ({ confirmAsync: async () => true }) }))
vi.mock("@/components/contacts/ContactModal", () => ({
  ContactModal: ({ contact }: { contact: { name: string } | null }) => <p>{`Forma: ${contact?.name}`}</p>,
}))
vi.mock("@/components/contacts/ContactDetailModal", () => ({ ContactDetailModal: () => null }))
vi.mock("@/components/AnimatedList", () => ({
  default: ({ items, renderItem }: { items: { id: string }[]; renderItem: (item: { id: string }) => React.ReactNode }) =>
    items.map((item) => <tr key={item.id}>{renderItem(item)}</tr>),
}))

import { ContactsList } from "@/components/contacts/ContactsList"
import { useContactActions } from "@/components/contacts/hooks/useContacts"
import { ApiError } from "@/lib/client/api"
import type { Contact } from "@/lib/types/contact"

const contact = (id: string, ownerId: string | null) =>
  ({
    id,
    ownerId,
    name: `Mijoz ${id}`,
    phone: null,
    email: null,
    archivedAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    identities: [],
  }) as unknown as Contact

function renderList(
  permissions: Record<string, boolean>,
  list: (url: string) => Contact[] = () => [contact("1", "me"), contact("2", "other")]
) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      Response.json(
        url.startsWith("/api/me/permissions")
          ? { permissions: { contacts: permissions } }
          : { contacts: list(url), total: list(url).length, page: 1, limit: 25, totalPages: 1 }
      )
    )
  )
  request.mockResolvedValue({ user: { id: "me" } })
  render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <ContactsList />
    </SWRConfig>
  )
}

const openRowMenu = async (name: string) => {
  fireEvent.keyDown(await screen.findByRole("button", { name: `${name} bilan amallar` }), { key: "Enter" })
  await screen.findByRole("menuitem", { name: "Ko'rish" })
}

beforeEach(() => vi.clearAllMocks())
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe("ContactsList permissions", () => {
  it("offers an operator only what the server allows", async () => {
    renderList({ view: true, create: true, edit: true })

    expect(await screen.findByRole("button", { name: "Mijoz qo'shish" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Eksport qilish" })).not.toBeInTheDocument()
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument()

    await openRowMenu("Mijoz 2")
    expect(screen.queryByRole("menuitem", { name: "Tahrirlash" })).not.toBeInTheDocument()
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" })

    await openRowMenu("Mijoz 1")
    expect(screen.getByRole("menuitem", { name: "Tahrirlash" })).toBeInTheDocument()
    expect(screen.queryByRole("menuitem", { name: "O'chirish" })).not.toBeInTheDocument()
  })

  it("fills the edit form with the current values from the server, not with the old row", async () => {
    renderList({ view: true, edit: true })
    await openRowMenu("Mijoz 1")
    request.mockResolvedValue({ contact: { ...contact("1", "me"), name: "Yangilangan ism" } })
    fireEvent.click(screen.getByRole("menuitem", { name: "Tahrirlash" }))

    expect(await screen.findByText("Forma: Yangilangan ism")).toBeInTheDocument()
    expect(request).toHaveBeenLastCalledWith("/api/contacts/1")
  })

  it("drops the selection when the filter changes", async () => {
    renderList({ view: true, view_all: true, edit: true, edit_all: true })

    fireEvent.click(await screen.findByRole("checkbox", { name: "Mijoz 1ni tanlash" }))
    expect(screen.getByText("1 ta mijoz tanlandi")).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "Faqat faollar" }))
    await waitFor(() => expect(screen.queryByText("1 ta mijoz tanlandi")).not.toBeInTheDocument())
  })
})

describe("ContactsList empty state", () => {
  it("does not claim there are no customers while archived ones exist, and shows them on request", async () => {
    renderList({ view: true }, (url) => (url.includes("includeArchived=true") ? [contact("1", "me")] : []))

    expect(await screen.findByText("Faol mijozlar yo'q")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Arxivlanganlarni ham ko'rsatish" }))

    expect(await screen.findByRole("button", { name: "Mijoz 1 bilan amallar" })).toBeInTheDocument()
  })
})

describe("useContactActions bulk actions", () => {
  const selectMany = (count: number) => {
    const { result } = renderHook(() => useContactActions())
    act(() => result.current.toggleSelectAll(Array.from({ length: count }, (_, i) => contact(`c${i}`, null))))
    return result
  }
  const sentIds = (call: number) => JSON.parse(request.mock.calls[call][1].body).ids as string[]

  it("sends more than 100 contacts in chunks and reports the server count", async () => {
    request.mockResolvedValueOnce({ count: 100 }).mockResolvedValueOnce({ count: 47 })
    const onSuccess = vi.fn()
    const result = selectMany(150)

    await act(() => result.current.handleBulkDelete(onSuccess))

    expect([sentIds(0).length, sentIds(1).length]).toEqual([100, 50])
    expect(toast.success).toHaveBeenCalledWith("147 ta mijoz savatchaga o'tkazildi")
    expect(result.current.selectedIds).toEqual([])
    expect(onSuccess).toHaveBeenCalledOnce()
  })

  it("keeps the contacts that failed selected", async () => {
    request.mockResolvedValueOnce({ count: 100 }).mockRejectedValueOnce(new (ApiError as unknown as new (message: string) => Error)("Server band"))
    const result = selectMany(150)

    await act(() => result.current.handleBulkChangeOwner("user-2", vi.fn()))

    expect(toast.success).not.toHaveBeenCalled()
    expect(toast.error).toHaveBeenCalledWith(
      "100 ta mijozning mas'uli o'zgartirildi. Qolganlari bajarilmadi: Server band"
    )
    expect(result.current.selectedIds).toHaveLength(50)
  })
})
