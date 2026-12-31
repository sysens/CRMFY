import { afterEach, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import "@testing-library/jest-dom"
import { SWRConfig } from "swr"

const { push } = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }))
vi.mock("@/components/realtime-provider", () => ({
  getSafeNotificationLink: vi.fn(),
  useRealtime: () => ({ notifications: [], unreadCount: 0, markAllAsRead: vi.fn(), markAsRead: vi.fn() }),
}))
vi.mock("@/components/theme-toggle", () => ({ ThemeToggle: () => null }))
vi.mock("@/components/animate-ui/components/radix/sidebar", () => ({ SidebarTrigger: () => null }))
vi.mock("@/components/layout/PresenceToggle", () => ({ PresenceToggle: () => null }))
vi.mock("@/components/layout/NotificationPopover", () => ({ NotificationPopover: () => null }))
vi.mock("@/components/layout/WorkspaceSwitcher", () => ({ WorkspaceSwitcher: () => null }))

import { Header } from "@/components/layout/Header"

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const openSearch = async (value: string) => {
  fireEvent.keyDown(document.body, { key: "/", code: "Slash" })
  const input = await screen.findByRole("textbox")
  fireEvent.change(input, { target: { value } })
  return input
}

it("shows leads and nameless contacts, and Esc closes the panel from the search field", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json({
        results: {
          leads: [{ id: "l1", title: null, name: "Vali lid", email: null }],
          contacts: [{ id: "c1", name: null, phone: "+998901234567", email: null }],
          deals: [],
          tasks: [],
        },
      })
    )
  )
  render(<Header title="Ish stoli" />)

  const input = await openSearch("90")
  expect(await screen.findByText("+998901234567")).toBeInTheDocument()
  expect(screen.getByText("Vali lid")).toBeInTheDocument()

  act(() => input.focus())
  fireEvent.keyDown(input, { key: "ArrowDown" })
  expect(screen.getByRole("button", { name: "Vali lid" })).toHaveFocus()

  fireEvent.keyDown(input, { key: "Escape", code: "Escape" })
  await waitFor(() => expect(screen.queryByText("Vali lid")).not.toBeInTheDocument())

  await openSearch("90")
  fireEvent.click(await screen.findByText("Vali lid"))
  expect(push).toHaveBeenCalledWith("/leads?id=l1")
  // Natija tanlangach maydon yopiladi, shunda "/" uni yana ochadi
  await waitFor(() => expect(screen.queryByRole("textbox")).not.toBeInTheDocument())
})

it("reports a failed search instead of keeping the results of the previous one", async () => {
  const fetchMock = vi.fn(async () =>
    Response.json({ results: { leads: [{ id: "l1", title: null, name: "Vali lid", email: null }], contacts: [], deals: [], tasks: [] } })
  )
  vi.stubGlobal("fetch", fetchMock)
  vi.spyOn(console, "error").mockImplementation(() => {})
  render(<Header title="Ish stoli" />)

  const input = await openSearch("vali")
  await screen.findByText("Vali lid")

  fetchMock.mockResolvedValue(Response.json({ error: "xato" }, { status: 500 }))
  fireEvent.change(input, { target: { value: "gani" } })

  expect(await screen.findByRole("alert")).toHaveTextContent("Qidiruvda xatolik")
  expect(screen.queryByText("Vali lid")).not.toBeInTheDocument()
})

it("does not show the answer of a closed search under the next text", async () => {
  let answerFirst: ((response: Response) => void) | undefined
  vi.stubGlobal(
    "fetch",
    vi.fn(
      (url: string, init?: RequestInit) =>
        new Promise<Response>((resolve, reject) => {
          if (!url.startsWith("/api/search")) return
          answerFirst ??= resolve
          init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")))
        })
    )
  )
  render(<Header title="Ish stoli" />)

  const input = await openSearch("vali")
  await waitFor(() => expect(answerFirst).toBeDefined())
  fireEvent.keyDown(input, { key: "Escape", code: "Escape" })
  await act(() => new Promise((resolve) => setTimeout(resolve, 350)))
  await act(async () =>
    answerFirst?.(Response.json({ results: { leads: [{ id: "l1", title: null, name: "Vali lid", email: null }], contacts: [], deals: [], tasks: [] } }))
  )

  await openSearch("gani")
  expect(await screen.findByText("Global qidiruv")).toBeInTheDocument()
  expect(screen.queryByText("Vali lid")).not.toBeInTheDocument()
})

it("shows the number of unread customer messages on the menu button", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ totalUnread: 3, permissions: { inbox: { view: true } } })))
  render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <Header title="Ish stoli" />
    </SWRConfig>
  )

  expect(await screen.findByText("3")).toHaveTextContent("3 ta o'qilmagan xabar")
})
