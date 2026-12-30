import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { toast } from "sonner"

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }))
vi.mock("@/lib/client/fetch-with-csrf", () => ({ fetchWithCsrf: vi.fn() }))

import { PresenceToggle } from "@/components/layout/PresenceToggle"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"

const MINUTE_MS = 60_000

describe("PresenceToggle heartbeat", () => {
  const fetchMock = vi.fn(() => new Promise<Response>(() => {}))
  const advance = (minutes: number) => act(() => void vi.advanceTimersByTime(minutes * MINUTE_MS))

  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal("fetch", fetchMock)
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it("stops while the open tab is unattended and resumes at once when the user returns", () => {
    render(<PresenceToggle />)
    advance(60)
    const whileActive = fetchMock.mock.calls.length
    expect(whileActive).toBe(61)

    advance(120)
    expect(fetchMock).toHaveBeenCalledTimes(whileActive)

    act(() => void window.dispatchEvent(new Event("pointermove")))
    expect(fetchMock).toHaveBeenCalledTimes(whileActive + 1)
    advance(1)
    expect(fetchMock).toHaveBeenCalledTimes(whileActive + 2)
  })
})

describe("PresenceToggle status", () => {
  const presence = { clockedInAt: null, clockedOutAt: null, totalMinutesToday: 480, onlineMinutesToday: 420, awayMinutesToday: 60 }

  beforeEach(() => void vi.mocked(toast.error).mockClear())

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it("shows worked time without pauses after clock-out", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ...presence, status: "OFFLINE" })))
    render(<PresenceToggle />)
    await act(async () => {})

    fireEvent.focus(screen.getByRole("button", { name: "Ishga kelish" }))
    expect((await screen.findAllByText("Bugun: 7 soat 0 daq")).length).toBeGreaterThan(0)
    expect(screen.getAllByText("Pauza: 1 soat 0 daq").length).toBeGreaterThan(0)
  })

  it.each([
    ["the server rejects it", () => Promise.resolve(Response.json({ error: "xato" }, { status: 500 }))],
    ["the network is down", () => Promise.reject(new TypeError("Failed to fetch"))],
  ])("tells the employee that clock-out was not saved when %s", async (_case, respond) => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ...presence, status: "ONLINE" })))
    vi.mocked(fetchWithCsrf).mockImplementationOnce(respond)
    render(<PresenceToggle />)

    fireEvent.click(await screen.findByRole("button", { name: "Ishdan ketish" }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Holat saqlanmadi, qayta urinib ko'ring"))
    expect(screen.getByRole("button", { name: "Ishdan ketish" })).toBeTruthy()
  })
})
