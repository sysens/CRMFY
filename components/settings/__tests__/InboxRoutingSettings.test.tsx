import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom"

import InboxRoutingSettings from "@/components/settings/InboxRoutingSettings"

const fetchWithCsrf = vi.hoisted(() => vi.fn())
vi.mock("@/lib/client/fetch-with-csrf", () => ({ fetchWithCsrf }))

let roleName: string

describe("InboxRoutingSettings", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    roleName = "Operator"
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        Response.json(
          url.startsWith("/api/roles")
            ? { roles: [{ name: "Admin", isSystem: true }, { name: "Operator" }, { name: "Sotuvchi" }] }
            : { mode: "centralized", distribution: { roleName, requireOnline: true } }
        )
      )
    )
    fetchWithCsrf.mockImplementation(async () => Response.json({ mode: "per_user" }))
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it("'Bekor qilish' taqsimot sozlamasini ham asl holiga qaytaradi", async () => {
    render(<InboxRoutingSettings />)
    const onlineOnly = await screen.findByRole("switch")
    fireEvent.click(onlineOnly)
    expect(onlineOnly).not.toBeChecked()

    fireEvent.click(screen.getByRole("button", { name: "Bekor qilish" }))

    expect(screen.getByRole("switch")).toBeChecked()
    expect(screen.queryByRole("button", { name: "Bekor qilish" })).toBeNull()
  })

  it("mavjud bo'lmagan rol haqida ogohlantiradi", async () => {
    roleName = "Operatorlar"
    render(<InboxRoutingSettings />)

    expect(await screen.findByText(/Bunday rol yo'q/)).toBeInTheDocument()
    expect(screen.getByLabelText("Lidlarni oladigan rol")).toHaveTextContent("Operatorlar (topilmadi)")
  })

  it("per_user rejimida yashirin taqsimot sozlamasini yubormaydi", async () => {
    render(<InboxRoutingSettings />)
    fireEvent.click(await screen.findByText("Har bir xodim o'zi ulaydi"))
    fireEvent.click(screen.getByRole("button", { name: "Saqlash" }))

    await waitFor(() => expect(fetchWithCsrf).toHaveBeenCalled())
    expect(JSON.parse(fetchWithCsrf.mock.calls[0][1].body)).toEqual({ mode: "per_user", backfillAssignedUsers: false })
  })
})
