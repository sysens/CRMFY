import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SaveToggle } from "@/components/ui/save-toggle"

describe("SaveToggle", () => {
  let done: number[]
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
    done = []
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  const save = async () => {
    const view = render(<SaveToggle onClick={() => Promise.resolve()} />)
    await act(async () => void fireEvent.click(screen.getByRole("button")))
    return view
  }

  it("says it saved, then goes back to the start", async () => {
    await save()
    await act(async () => void vi.advanceTimersByTime(650))
    expect(screen.getByText("Saqlandi")).toBeTruthy()
    await act(async () => void vi.advanceTimersByTime(1550))
    expect(screen.getByText("Saqlash")).toBeTruthy()
  })

  it("leaves none of its timers behind when it is closed right after saving", async () => {
    const set = vi.spyOn(window, "setTimeout").mockImplementation(((_: unknown, ms = 0) => done.push(ms)) as never)
    const clear = vi.spyOn(window, "clearTimeout").mockImplementation(() => {})
    const { unmount } = await save()
    const ours = set.mock.results.filter((_, i) => set.mock.calls[i][1] === 650).map((r) => r.value)
    unmount()
    expect(ours).toHaveLength(1)
    expect(clear.mock.calls.map(([id]) => id)).toEqual(expect.arrayContaining(ours))
  })
})
