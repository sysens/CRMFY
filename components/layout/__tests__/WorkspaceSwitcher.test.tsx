import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import "@testing-library/jest-dom"
import { SWRConfig } from "swr"

import { WorkspaceSwitcher } from "../WorkspaceSwitcher"
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { api } from "@/lib/client/api"

const renderMenu = () =>
  render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <DropdownMenu open>
        <DropdownMenuTrigger>Hisob</DropdownMenuTrigger>
        <DropdownMenuContent>
          <WorkspaceSwitcher />
          <span>Chiqish</span>
        </DropdownMenuContent>
      </DropdownMenu>
    </SWRConfig>
  )

describe("WorkspaceSwitcher", () => {
  const assign = vi.fn()

  beforeEach(() => {
    vi.stubGlobal("location", { ...window.location, assign })
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    assign.mockReset()
  })

  it("switches to the chosen workspace and reloads the app", async () => {
    const request = vi.spyOn(api, "request").mockResolvedValue({
      currentWorkspaceId: "ws-1",
      workspaces: [{ id: "ws-1", name: "Birinchi" }, { id: "ws-2", name: "Ikkinchi" }],
    } as never)
    renderMenu()

    expect(await screen.findByRole("menuitemradio", { name: "Birinchi" })).toBeChecked()
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Ikkinchi" }))

    await waitFor(() => expect(assign).toHaveBeenCalledWith("/dashboard"))
    expect(request).toHaveBeenCalledWith("/api/me/workspaces", {
      method: "POST",
      body: JSON.stringify({ workspaceId: "ws-2" }),
    })
  })

  it("stays hidden for a user with a single workspace", async () => {
    const request = vi.spyOn(api, "request").mockResolvedValue({
      currentWorkspaceId: "ws-1",
      workspaces: [{ id: "ws-1", name: "Birinchi" }],
    } as never)
    renderMenu()

    await waitFor(() => expect(request).toHaveBeenCalled())
    expect(screen.queryByRole("menuitemradio")).not.toBeInTheDocument()
  })
})
