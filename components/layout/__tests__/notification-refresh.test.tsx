import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import "@testing-library/jest-dom"
import { SWRConfig } from "swr"

import { RealtimeProvider, useRealtime } from "@/components/realtime-provider"

const pusher = vi.hoisted(() => ({
  isConnected: false,
  onNotification: undefined as ((event: Record<string, unknown>) => void) | undefined,
}))

vi.mock("@/lib/client/use-pusher", () => ({
  usePusher: (options: { onNotification: typeof pusher.onNotification }) => {
    pusher.onNotification = options.onNotification
    return { isConnected: pusher.isConnected }
  },
}))
const toastError = vi.hoisted(() => vi.fn())
vi.mock("sonner", () => ({ toast: { error: toastError } }))
vi.mock("@/lib/client/session-notifications", () => ({ showSessionNotification: vi.fn() }))
vi.mock("@/lib/client/sound-manager", () => ({
  playNotificationSound: vi.fn(),
  requestNotificationPermission: vi.fn(),
  showBrowserNotification: vi.fn(),
}))

const row = (id: string) => ({
  id,
  title: `Xabar ${id}`,
  body: "matn",
  type: "info",
  link: null,
  isRead: false,
  createdAt: "2026-04-22T09:00:00.000Z",
})

function Bell() {
  const { notifications, unreadCount, loadOlderNotifications, markAllAsRead } = useRealtime()
  return (
    <>
      <p>{`${unreadCount}: ${notifications.map((item) => item.title).join(",")}`}</p>
      <p>{`unread rows: ${notifications.filter((item) => !item.isRead).length}`}</p>
      <button onClick={markAllAsRead}>read all</button>
      {loadOlderNotifications ? <button onClick={() => void loadOlderNotifications()}>older</button> : null}
    </>
  )
}

const tree = () => (
  // revalidateOnFocus: false — components/Providers.tsx'dagi global sozlama
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, revalidateOnFocus: false, focusThrottleInterval: 0 }}>
    <RealtimeProvider workspaceId="ws-1" userId="user-1">
      <Bell />
    </RealtimeProvider>
  </SWRConfig>
)

describe("RealtimeProvider notifications", () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    pusher.isConnected = false
  })

  it("picks up rows stored while Pusher was down and does not duplicate a pushed row", async () => {
    let stored = [row("n1")]
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ notifications: stored, unreadCount: stored.length }))
    )

    const { rerender } = render(tree())
    await screen.findByText("1: Xabar n1")

    act(() => pusher.onNotification?.({ id: "n2", title: "Xabar n2", body: "matn", ts: "2026-04-22T09:01:00.000Z" }))
    expect(screen.getByText("2: Xabar n2,Xabar n1")).toBeInTheDocument()

    stored = [{ ...row("n3"), createdAt: "2026-04-22T09:02:00.000Z" }, { ...row("n2"), createdAt: "2026-04-22T09:01:00.000Z" }, row("n1")]
    pusher.isConnected = true
    rerender(tree())

    await waitFor(() => expect(screen.getByText("3: Xabar n3,Xabar n2,Xabar n1")).toBeInTheDocument())
  })

  it("pages back to the oldest row, and a periodic refresh does not restart the paging", async () => {
    const newest = { ...row("n3"), createdAt: "2026-04-22T09:02:00.000Z" }
    const middle = { ...row("n2"), createdAt: "2026-04-22T09:01:00.000Z" }
    const pages: Record<string, unknown> = {
      "": { notifications: [newest], unreadCount: 3, nextCursor: "n3" },
      n3: { notifications: [middle], unreadCount: 3, nextCursor: "n2" },
      n2: { notifications: [row("n1")], unreadCount: 3, nextCursor: null },
    }
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => Response.json(pages[new URL(url, "http://localhost").searchParams.get("cursor") ?? ""]))
    )
    render(tree())
    await screen.findByText("3: Xabar n3")

    fireEvent.click(screen.getByText("older"))
    await screen.findByText("3: Xabar n3,Xabar n2")

    await act(() => new Promise((resolve) => setTimeout(resolve, 10)))
    act(() => void window.dispatchEvent(new Event("focus")))
    // SWR fokusdan keyingi so'rovni taymer orqali yuboradi
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3))

    fireEvent.click(screen.getByText("older"))
    await screen.findByText("3: Xabar n3,Xabar n2,Xabar n1")
    expect(screen.queryByText("older")).not.toBeInTheDocument()
  })

  it("reloads when the user comes back to the tab", async () => {
    let stored = [row("n1")]
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ notifications: stored, unreadCount: stored.length }))
    )
    render(tree())
    await screen.findByText("1: Xabar n1")
    // SWR fokusni birinchi yuklashdan keyingi navbatda tinglay boshlaydi
    await act(() => new Promise((resolve) => setTimeout(resolve, 10)))

    stored = [{ ...row("n2"), createdAt: "2026-04-22T09:01:00.000Z" }, row("n1")]
    act(() => void window.dispatchEvent(new Event("focus")))

    expect(await screen.findByText("2: Xabar n2,Xabar n1")).toBeInTheDocument()
  })

  it("brings the unread rows back and says so when the read mark was not saved", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) =>
        init?.method === "PATCH"
          ? Response.json({ error: "xato" }, { status: 500 })
          : Response.json({ notifications: [row("n1")], unreadCount: 11 })
      )
    )
    render(tree())
    await screen.findByText("11: Xabar n1")

    fireEvent.click(screen.getByText("read all"))
    expect(screen.getByText("0: Xabar n1")).toBeInTheDocument()

    await waitFor(() => expect(toastError).toHaveBeenCalledOnce())
    expect(await screen.findByText("11: Xabar n1")).toBeInTheDocument()
    expect(screen.getByText("unread rows: 1")).toBeInTheDocument()
  })

  it("checks the session when the poll is answered with 401", async () => {
    window.history.pushState({}, "", "/deals")
    const fetchMock = vi.fn(async (url: string) =>
      url === "/api/auth/session"
        ? Response.json({ authenticated: true })
        : Response.json({ error: "Unauthorized" }, { status: 401 })
    )
    vi.stubGlobal("fetch", fetchMock)
    render(tree())

    await waitFor(() => expect(fetchMock.mock.calls.map(([url]) => url)).toContain("/api/auth/session"))
  })
})
