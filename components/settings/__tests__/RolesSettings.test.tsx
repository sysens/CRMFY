import type { ReactNode } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { SWRConfig } from "swr"
import "@testing-library/jest-dom"

import RolesSettings from "@/components/settings/RolesSettings"
import { api } from "@/lib/client/api"

vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirmDialog: () => ({ confirmAsync: vi.fn() }) }))
// Radix Select jsdom'da ochilmaydi — native select bilan almashtiriladi.
vi.mock("@/components/ui/select", () => ({
  Select: ({ value, onValueChange, children }: { value: string; onValueChange: (value: string) => void; children: ReactNode }) => (
    <select aria-label="Shablon" value={value} onChange={(event) => onValueChange(event.target.value)}>{children}</select>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: ReactNode }) => <>{children}</>,
  SelectItem: ({ value, children }: { value: string; children: ReactNode }) => <option value={value}>{children}</option>,
}))

const roles = {
  roles: [
    {
      id: "role-op",
      name: "Operator",
      description: "Chatlar",
      isDefault: true,
      permissions: [{ id: "p-1", resource: "inbox", action: "edit", allowed: true }],
    },
  ],
  resources: ["inbox"],
  actions: ["view", "edit"],
}

describe("RolesSettings: new role from a template", () => {
  afterEach(cleanup)

  it("creates a new role with the copied permissions and never patches the template", async () => {
    const request = vi.spyOn(api, "request").mockImplementation(async () => roles as never)
    render(<RolesSettings />)

    await screen.findByText("Operator")
    fireEvent.click(screen.getByRole("button", { name: "Rol qo'shish" }))
    fireEvent.change(await screen.findByLabelText("Shablon"), { target: { value: "role-op" } })
    fireEvent.change(screen.getByLabelText("Yangi rol nomi"), { target: { value: "Katta operator" } })
    fireEvent.click(screen.getByRole("button", { name: "Saqlash" }))

    await waitFor(() => expect(request.mock.calls.some(([, init]) => init?.method === "POST")).toBe(true))
    const [url, init] = request.mock.calls.find(([, options]) => options?.method === "POST")!
    expect(url).toBe("/api/roles")
    expect(JSON.parse(String(init?.body))).toEqual({
      name: "Katta operator",
      description: "Chatlar",
      permissions: [
        { resource: "inbox", action: "view", allowed: false },
        { resource: "inbox", action: "edit", allowed: true },
      ],
    })
    expect(request.mock.calls.some(([, options]) => options?.method === "PATCH")).toBe(false)
  })

  it("shows a failed load as an error with a retry, not as an empty workspace", async () => {
    const request = vi.spyOn(api, "request").mockRejectedValue(new Error("500"))
    render(
      <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
        <RolesSettings />
      </SWRConfig>
    )

    expect(await screen.findByRole("alert")).toHaveTextContent("Rollar yuklanmadi")
    expect(screen.queryByText("Maxsus rollar topilmadi")).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Rol qo'shish" })).toBeDisabled()

    request.mockResolvedValue(roles as never)
    fireEvent.click(screen.getByRole("button", { name: "Qayta urinish" }))
    expect(await screen.findByText("Operator")).toBeInTheDocument()
  })

  it("lets a viewer without settings:edit look at a role but not change it", async () => {
    vi.spyOn(api, "request").mockResolvedValue(roles as never)
    render(
      <SWRConfig value={{ provider: () => new Map() }}>
        <RolesSettings canEdit={false} />
      </SWRConfig>
    )

    await screen.findByText("Operator")
    expect(screen.queryByRole("button", { name: "Rol qo'shish" })).not.toBeInTheDocument()
    expect(screen.queryByTitle("O'chirish")).not.toBeInTheDocument()

    fireEvent.click(screen.getByTitle("Ko'rish (tahrirlash mumkin emas)"))
    for (const checkbox of await screen.findAllByRole("checkbox")) expect(checkbox).toBeDisabled()
    expect(screen.queryByRole("button", { name: /saqlash/i })).not.toBeInTheDocument()
  })

  it("forgets cancelled permission changes when the same role is opened again", async () => {
    vi.spyOn(api, "request").mockResolvedValue(roles as never)
    render(
      <SWRConfig value={{ provider: () => new Map() }}>
        <RolesSettings />
      </SWRConfig>
    )

    const openPermissions = async () => {
      fireEvent.click(await screen.findByTitle("Tahrirlash"))
      fireEvent.mouseDown(await screen.findByRole("tab", { name: "Ruxsatlar" }), { button: 0 })
      return screen.findByRole("checkbox", { name: "Xabarlar: Ko'rish" })
    }

    const checkbox = await openPermissions()
    fireEvent.click(checkbox)
    expect(checkbox).toBeChecked()
    fireEvent.click(screen.getByRole("button", { name: "Bekor qilish" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())

    expect(await openPermissions()).not.toBeChecked()
  })

  it("keeps the role's content while the dialog closes and starts empty for a new role", async () => {
    vi.spyOn(api, "request").mockResolvedValue(roles as never)
    render(
      <SWRConfig value={{ provider: () => new Map() }}>
        <RolesSettings />
      </SWRConfig>
    )
    fireEvent.click(await screen.findByTitle("Tahrirlash"))
    const dialog = await screen.findByRole("dialog")

    // Radix yopilish animatsiyasi tugaguncha oynani DOM'da saqlaydi
    const animated = vi.spyOn(window, "getComputedStyle").mockImplementation(
      () => ({ animationName: dialog.dataset.state === "closed" ? "exit" : "enter", display: "block", getPropertyValue: () => "" }) as never
    )
    fireEvent.click(screen.getByText("Bekor qilish"))
    expect(dialog).toHaveAttribute("data-state", "closed")
    expect(dialog).toHaveTextContent("Rolni tahrirlash")
    animated.mockRestore()
    cleanup()

    render(
      <SWRConfig value={{ provider: () => new Map() }}>
        <RolesSettings />
      </SWRConfig>
    )
    fireEvent.click(await screen.findByTitle("Tahrirlash"))
    fireEvent.click(await screen.findByRole("button", { name: "Bekor qilish" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
    fireEvent.click(screen.getByRole("button", { name: "Rol qo'shish" }))
    expect(await screen.findByLabelText("Yangi rol nomi")).toHaveValue("")
    expect(screen.getByPlaceholderText("Rol haqida qisqacha")).toHaveValue("")
  })

  it("offers no 'all records' switch for applications, where it changes nothing", async () => {
    vi.spyOn(api, "request").mockImplementation(
      async () => ({ roles: [], resources: ["applications", "deals"], actions: ["view", "edit_all"] }) as never
    )
    render(
      <SWRConfig value={{ provider: () => new Map() }}>
        <RolesSettings />
      </SWRConfig>
    )

    fireEvent.click(await screen.findByRole("button", { name: "Rol qo'shish" }))
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Ruxsatlar" }))

    const names = (await screen.findAllByRole("checkbox")).map((checkbox) => checkbox.getAttribute("aria-label"))
    expect(names).toEqual(["Arizalar: Ko'rish", "Bitimlar: Ko'rish", "Bitimlar: Barchasini tahrirlash"])
  })
})
