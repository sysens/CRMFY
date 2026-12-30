import { afterEach, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import "@testing-library/jest-dom"

import { UtelSettings } from "@/components/settings/UtelSettings"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"

const toastSuccess = vi.hoisted(() => vi.fn())
vi.mock("sonner", () => ({ toast: { success: toastSuccess } }))
vi.mock("@/lib/client/fetch-with-csrf", () => ({ fetchWithCsrf: vi.fn() }))
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirmDialog: () => ({ confirmAsync: vi.fn() }) }))
vi.mock("@/components/settings/UtelExtensionMappings", () => ({
  UtelExtensionMappings: ({ enabled }: { enabled: boolean }) => (enabled ? <p>mappings</p> : null),
}))

const account = {
  subdomain: "cc999",
  email: "pbx@example.com",
  defaultExtension: "100",
  webhookUrlConfigured: false,
  lastError: null,
}

function renderWithStatus(status: string, me: object = { membership: { role: "admin" } }) {
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async (url: string) =>
        new Response(JSON.stringify(url === "/api/me" ? me : { data: { ...account, status } }))
    )
  )
  render(<UtelSettings />)
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it.each(["disconnected", "error"])("lets the admin reconnect a Utel account in status %s", async (status) => {
  renderWithStatus(status)

  const reconnect = await screen.findByRole("button", { name: "Qayta ulash" })
  await vi.waitFor(() => expect(reconnect).toBeEnabled())
  fireEvent.click(reconnect)

  expect(screen.getByLabelText("Subdomain")).toHaveValue("cc999")
  expect(screen.getByLabelText("Default extension (ixtiyoriy)")).toHaveValue("100")
})

it("shows one error at a time and forgets it when the form is cancelled", async () => {
  vi.mocked(fetchWithCsrf).mockImplementation(async () => new Response('{"error":"Parol qisqa"}', { status: 400 }))
  renderWithStatus("disconnected")
  const reconnect = await screen.findByRole("button", { name: "Qayta ulash" })
  await vi.waitFor(() => expect(reconnect).toBeEnabled())
  fireEvent.click(reconnect)
  fireEvent.change(screen.getByLabelText("Parol"), { target: { value: "123" } })

  fireEvent.click(screen.getByRole("button", { name: "Test qilish" }))
  await screen.findByText("Parol qisqa")
  fireEvent.click(screen.getByRole("button", { name: "Ulash" }))
  await vi.waitFor(() => expect(fetchWithCsrf).toHaveBeenLastCalledWith("/api/utel/account", expect.anything()))
  // Forma ortida kartada ham o'sha xato turadi, formaning o'zida esa bitta
  await vi.waitFor(() =>
    expect(screen.getAllByText("Parol qisqa").filter((node) => node.closest("[role=dialog]"))).toHaveLength(1)
  )

  fireEvent.click(screen.getByRole("button", { name: "Bekor qilish" }))
  await vi.waitFor(() => expect(screen.queryByText("Parol qisqa")).not.toBeInTheDocument())
})

it("hides webhook, sync and mapping controls while disconnected", async () => {
  renderWithStatus("disconnected")
  await screen.findByRole("button", { name: "Qayta ulash" })

  expect(screen.queryByRole("button", { name: "Webhook sozlash" })).not.toBeInTheDocument()
  expect(screen.queryByRole("button", { name: /sync qilish/ })).not.toBeInTheDocument()
  expect(screen.queryByRole("button", { name: "Uzish" })).not.toBeInTheDocument()
  expect(screen.queryByText("mappings")).not.toBeInTheDocument()
})

it("offers management, not reconnecting, while connected", async () => {
  renderWithStatus("connected")

  expect(await screen.findByRole("button", { name: "Webhook sozlash" })).toBeEnabled()
  expect(screen.getByText("mappings")).toBeInTheDocument()
  expect(screen.queryByRole("button", { name: "Qayta ulash" })).not.toBeInTheDocument()
})

it("stays hidden from a platform admin who is not an admin of this workspace", async () => {
  renderWithStatus("connected", { user: { isAdmin: true }, membership: { role: "manager" } })

  await vi.waitFor(() => expect(fetch).toHaveBeenCalledWith("/api/me", expect.anything()))
  await vi.waitFor(() => expect(screen.queryByRole("button")).not.toBeInTheDocument())
  expect(fetch).not.toHaveBeenCalledWith("/api/utel/account", expect.anything())
})

it("reports how much history was loaded and that older calls were left out", async () => {
  vi.mocked(fetchWithCsrf).mockResolvedValue(
    new Response(JSON.stringify({ data: { processed: 3000, skipped: 2, hasMore: true } }))
  )
  renderWithStatus("connected")

  fireEvent.click(await screen.findByRole("button", { name: /sync qilish/ }))

  await vi.waitFor(() =>
    expect(toastSuccess).toHaveBeenCalledWith(
      "Tarix sync qilindi: 3000 ta qo'ng'iroq saqlandi, 2 tasi o'tkazib yuborildi.",
      { description: expect.stringContaining("eskilari yuklanmadi") }
    )
  )
})
