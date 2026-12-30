import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import "@testing-library/jest-dom"

import { UtelExtensionMappings } from "@/components/settings/UtelExtensionMappings"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"

vi.mock("@/lib/client/fetch-with-csrf", () => ({ fetchWithCsrf: vi.fn() }))

const operator = { id: "user-1", name: "Aziza", email: "aziza@example.com", avatarUrl: null }
const row = (id: string, extension: string, assigned: boolean) => ({
  id,
  extension,
  title: null,
  reachable: true,
  sipUsername: extension,
  sipState: null,
  softphoneEnabled: assigned,
  hasSipPassword: true,
  userId: assigned ? operator.id : null,
  user: assigned ? operator : null,
})

beforeEach(async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({ data: { mappings: [row("m-1", "100", true), row("m-2", "101", false)], users: [operator] } })
        )
    )
  )
  vi.mocked(fetchWithCsrf).mockReset().mockImplementation(async () => new Response(JSON.stringify({ success: true })))
  render(<UtelExtensionMappings enabled />)
  await screen.findByText("#100")
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it("frees the operator's previous extension as soon as another one is assigned", async () => {
  const [first, second] = screen.getAllByRole("combobox")

  fireEvent.change(second!, { target: { value: operator.id } })

  await vi.waitFor(() => expect(second).toHaveValue(operator.id))
  expect(first).toHaveValue("")
  expect(screen.getAllByRole("switch")[0]).not.toBeChecked()
})

it("loads again instead of showing the old list when UTEL is disconnected and linked back", async () => {
  cleanup()
  vi.mocked(fetch).mockClear()
  const { rerender } = render(<UtelExtensionMappings enabled={false} />)
  expect(fetch).not.toHaveBeenCalled()

  for (const calls of [1, 2]) {
    rerender(<UtelExtensionMappings enabled />)
    expect(screen.getByText("Yuklanmoqda...")).toBeInTheDocument()
    expect(await screen.findByText("#100")).toBeInTheDocument()
    expect(fetch).toHaveBeenCalledTimes(calls)
    rerender(<UtelExtensionMappings enabled={false} />)
  }
})

it("does not keep the refresh button busy when UTEL is linked back during a refresh", async () => {
  cleanup()
  const { rerender } = render(<UtelExtensionMappings enabled />)
  await screen.findByText("#100")
  vi.mocked(fetch).mockReturnValue(new Promise(() => {}))
  fireEvent.click(screen.getByRole("button", { name: "Yangilash" }))
  expect(screen.getByRole("button", { name: "Yangilash" })).toBeDisabled()

  rerender(<UtelExtensionMappings enabled={false} />)
  rerender(<UtelExtensionMappings enabled />)
  expect(screen.getByRole("button", { name: "Yangilash" })).toBeEnabled()
})

it("does not reassign the operator when only the softphone is switched", async () => {
  fireEvent.click(screen.getAllByRole("switch")[0]!)

  await vi.waitFor(() => expect(screen.getAllByRole("switch")[0]).not.toBeChecked())
  const body = vi.mocked(fetchWithCsrf).mock.calls[0]![1]!.body
  expect(JSON.parse(String(body))).toEqual({ mappingId: "m-1", softphoneEnabled: false })
})
