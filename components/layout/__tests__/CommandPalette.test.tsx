import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import "@testing-library/jest-dom"

const { push } = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }))

import { CommandPalette } from "@/components/layout/CommandPalette"

const pressCtrlK = (target: Element) => fireEvent.keyDown(target, { key: "k", code: "KeyK", ctrlKey: true })
const type = (value: string) => fireEvent.change(screen.getByRole("textbox", { name: "Qidirish" }), { target: { value } })

beforeEach(() => {
  push.mockClear()
  render(
    <>
      <input aria-label="boshqa maydon" />
      <CommandPalette />
    </>
  )
  // Matn maydonida turganda ham ochiladi
  pressCtrlK(screen.getByLabelText("boshqa maydon"))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it("shows tasks and names a contact by its phone when it has no name", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json({
        results: {
          contacts: [{ id: "c1", name: null, phone: "+998901234567", email: null }],
          tasks: [{ id: "t1", title: "Qo'ng'iroq qilish", dueAt: null }],
        },
      })
    )
  )
  type("90")

  expect(await screen.findByText("+998901234567")).toBeInTheDocument()
  fireEvent.click(screen.getByText("Qo'ng'iroq qilish"))
  expect(push).toHaveBeenCalledWith("/tasks?id=t1")
})

it("says that the search failed and starts empty when reopened", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "limit" }, { status: 429 })))
  type("ali")
  expect(await screen.findByRole("alert")).toHaveTextContent("Qidiruvda xatolik")

  pressCtrlK(screen.getByRole("textbox", { name: "Qidirish" }))
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
  pressCtrlK(screen.getByLabelText("boshqa maydon"))
  expect(await screen.findByRole("textbox", { name: "Qidirish" })).toHaveValue("")
})

it("reacts to Cmd+K on a Mac", async () => {
  fireEvent.keyDown(screen.getByRole("textbox", { name: "Qidirish" }), { key: "k", code: "KeyK", metaKey: true })
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
})

it("ignores the answer of an older query", async () => {
  const answers: Array<(response: Response) => void> = []
  vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((resolve) => answers.push(resolve))))
  const deal = (title: string) =>
    Response.json({ results: { deals: [{ id: title, title, valueCents: 100, currency: "USD" }] } })

  type("al")
  await waitFor(() => expect(answers).toHaveLength(1))
  type("alisher")
  await waitFor(() => expect(answers).toHaveLength(2))
  answers[1](deal("Yangi natija"))
  expect(await screen.findByText("Yangi natija")).toBeInTheDocument()
  answers[0](deal("Eski natija"))
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(screen.queryByText("Eski natija")).not.toBeInTheDocument()
})

it("opens the first result with Enter, but not while a newer query is loading", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ results: { contacts: [{ id: "c1", name: "Ali", phone: null, email: null }] } }))
  )
  type("al")
  await screen.findByText("Ali")
  type("alisher")
  fireEvent.keyDown(screen.getByRole("textbox", { name: "Qidirish" }), { key: "Enter" })
  expect(push).not.toHaveBeenCalled()

  await waitFor(() => expect(screen.queryByText("Yuklanmoqda...")).not.toBeInTheDocument())
  fireEvent.keyDown(screen.getByRole("textbox", { name: "Qidirish" }), { key: "Enter" })
  expect(push).toHaveBeenCalledWith("/contacts/c1")
})

it("moves between the field and the results with the arrow keys", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json({
        results: {
          contacts: [
            { id: "c1", name: "Ali", phone: null, email: null },
            { id: "c2", name: "Alisher", phone: null, email: null },
          ],
        },
      })
    )
  )
  type("al")
  await screen.findByText("Alisher")
  const input = screen.getByRole("textbox", { name: "Qidirish" })
  const press = (key: string) => fireEvent.keyDown(document.activeElement ?? input, { key })

  press("ArrowDown")
  press("ArrowDown")
  expect(screen.getByRole("button", { name: "Alisher" })).toHaveFocus()
  // Oxirgi qatordan pastga o'tilmaydi
  press("ArrowDown")
  expect(screen.getByRole("button", { name: "Alisher" })).toHaveFocus()
  press("ArrowUp")
  press("ArrowUp")
  expect(input).toHaveFocus()
})

it("opens from a button, because a phone has no Ctrl+K", async () => {
  pressCtrlK(screen.getByRole("textbox", { name: "Qidirish" }))
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())

  fireEvent.click(screen.getByRole("button", { name: "Qidirish" }))
  expect(await screen.findByRole("textbox", { name: "Qidirish" })).toBeInTheDocument()
})
