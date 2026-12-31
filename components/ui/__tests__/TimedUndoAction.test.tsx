// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import { TimedUndoAction } from "@/components/ui/shimmer-button"

describe("TimedUndoAction", () => {
  it("offers the immediate delete as a button of its own that the keyboard reaches", async () => {
    const user = userEvent.setup()
    const onImmediateDelete = vi.fn()
    render(<TimedUndoAction onConfirm={vi.fn()} onImmediateDelete={onImmediateDelete} />)

    await user.click(screen.getByRole("button", { name: "O'chirish" }))
    const now = screen.getByRole("button", { name: "Darhol o'chirish" })
    expect(now.closest("button")?.parentElement?.closest("button")).toBeNull()

    now.focus()
    await user.keyboard("{Enter}")
    expect(onImmediateDelete).toHaveBeenCalledTimes(1)
  })
})
