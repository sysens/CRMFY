import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ request: vi.fn() }))

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock("@/lib/client/fetch-with-csrf", () => ({ fetchWithCsrf: mocks.request }))

import WorkspaceForm from "../WorkspaceForm"

describe("WorkspaceForm", () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it("lets a user without a workspace sign out and return to the login page", async () => {
    const replace = vi.fn()
    vi.stubGlobal("location", { ...window.location, replace })
    mocks.request.mockResolvedValueOnce(Response.json({ error: "x" }, { status: 500 })).mockResolvedValueOnce(Response.json({ ok: true }))
    render(<WorkspaceForm />)

    const button = screen.getByRole("button", { name: "Boshqa hisob bilan kirish" })
    fireEvent.click(button)
    await screen.findByText("Chiqishda xatolik yuz berdi")
    expect(replace).not.toHaveBeenCalled()

    fireEvent.click(button)
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"))
    expect(mocks.request).toHaveBeenLastCalledWith("/api/auth/logout", expect.objectContaining({ method: "POST" }))
  })
})
