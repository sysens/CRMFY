import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { SWRConfig } from "swr"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { DealTasksSection } from "../components/DealTasksSection"
import { api } from "@/lib/client/api"

const fakeFetch = (tasks: Record<string, boolean>) =>
  vi.fn(async (url: string) => Response.json(url === "/api/me/permissions" ? { permissions: { tasks } } : {}))

beforeEach(() => {
  vi.stubGlobal("fetch", fakeFetch({ create: true, delete: true, delete_all: true }))
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

it("vazifani bitim oynasining o'zida, shu bitimga bog'lab yaratadi", async () => {
  const list = vi.spyOn(api.tasks, "list").mockResolvedValue({ tasks: [] } as never)
  const create = vi.spyOn(api.tasks, "create").mockResolvedValue({} as never)
  const onTaskUpdate = vi.fn()
  render(<DealTasksSection dealId="deal-1" dealTitle="Katta bitim" onTaskUpdate={onTaskUpdate} />)

  fireEvent.click(await screen.findByRole("button", { name: "Vazifa qo'shish" }))
  expect(screen.getByDisplayValue("Katta bitim")).toBeTruthy()
  fireEvent.change(screen.getByPlaceholderText("Nima qilinishi kerak?"), { target: { value: "Qo'ng'iroq qilish" } })
  fireEvent.click(screen.getByRole("button", { name: "Vazifani saqlash" }))

  await waitFor(() => expect(onTaskUpdate).toHaveBeenCalledOnce())
  expect(create).toHaveBeenCalledWith(expect.objectContaining({ dealId: "deal-1", title: "Qo'ng'iroq qilish" }))
  expect(list).toHaveBeenCalledTimes(2)
  await waitFor(() => expect(screen.queryByPlaceholderText("Nima qilinishi kerak?")).toBeNull())
})

it("yuklash xatosini \"vazifa yo'q\" deb ko'rsatmaydi va qayta urinish mumkin", async () => {
  vi.spyOn(api.tasks, "list")
    .mockRejectedValueOnce(new Error("network"))
    .mockResolvedValue({ tasks: [{ id: "t-1", title: "Shartnoma yuborish", isDone: false, dueAt: null }] } as never)
  render(<DealTasksSection dealId="deal-1" dealTitle="Katta bitim" />)

  expect((await screen.findByRole("alert")).textContent).toContain("Vazifalarni yuklab bo'lmadi")
  expect(screen.queryByText(/ta vazifa/)).toBeNull()
  expect(screen.queryByText(/vazifalar yo'q/)).toBeNull()

  fireEvent.click(screen.getByRole("button", { name: "Qayta urinish" }))
  expect(await screen.findByText("Shartnoma yuborish")).toBeTruthy()
  expect(screen.queryByRole("alert")).toBeNull()
})

it("muddati o'tganini faqat bajarilmagan vazifada belgilaydi va tasdiqsiz o'chirmaydi", async () => {
  const anHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString()
  vi.spyOn(api.tasks, "list").mockResolvedValue({
    tasks: [
      { id: "t-1", title: "Kechikkan", isDone: false, dueAt: anHourAgo },
      { id: "t-2", title: "Bajarilgan", isDone: true, dueAt: anHourAgo },
    ],
  } as never)
  const remove = vi.spyOn(api.tasks, "delete").mockResolvedValue({} as never)
  render(<DealTasksSection dealId="deal-1" dealTitle="Katta bitim" />)

  const late = (await screen.findByText("Kechikkan")).closest("li") as HTMLElement
  const done = screen.getByText("Bajarilgan").closest("li") as HTMLElement
  expect(late.querySelector(".text-destructive")).toBeTruthy()
  expect(done.querySelector(".text-destructive")).toBeNull()

  fireEvent.click(await within(late).findByRole("button", { name: "O'chirish" }))
  expect(remove).not.toHaveBeenCalled()
  const confirm = await screen.findByRole("alertdialog")
  expect(confirm.textContent).toContain("Kechikkan")
  fireEvent.click(within(confirm).getByRole("button", { name: "O'chirish" }))
  await waitFor(() => expect(remove).toHaveBeenCalledWith("t-1"))
})

it("yaratish va o'chirish huquqi bo'lmagan xodimga tugmalar ko'rsatilmaydi", async () => {
  const fetchMock = fakeFetch({ view: true, edit: true })
  vi.stubGlobal("fetch", fetchMock)
  vi.spyOn(api.tasks, "list").mockResolvedValue({
    tasks: [{ id: "t-1", title: "Shartnoma yuborish", isDone: false, dueAt: null }],
  } as never)
  render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <DealTasksSection dealId="deal-1" dealTitle="Katta bitim" />
    </SWRConfig>
  )

  await screen.findByText("Shartnoma yuborish")
  await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/me/permissions", expect.anything()))
  await act(async () => {})
  expect(screen.queryByRole("button", { name: "O'chirish" })).toBeNull()
  expect(screen.queryByRole("button", { name: "Vazifa qo'shish" })).toBeNull()
})

it("bajarildi belgisini faqat vazifani tahrirlay oladigan xodimga beradi", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      Response.json(
        url === "/api/me/permissions" ? { permissions: { tasks: { view: true, view_all: true, edit: true } } } : { user: { id: "u-1" } }
      )
    )
  )
  vi.spyOn(api.tasks, "list").mockResolvedValue({
    tasks: [
      { id: "t-1", title: "Meniki", isDone: false, dueAt: null, ownerId: "u-2", assignees: [{ id: "u-1" }] },
      { id: "t-2", title: "Birovniki", isDone: false, dueAt: null, ownerId: "u-2", assignees: [] },
    ],
  } as never)
  render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <DealTasksSection dealId="deal-1" dealTitle="Katta bitim" />
    </SWRConfig>
  )

  const mine = (await screen.findByText("Meniki")).closest("li") as HTMLElement
  const foreign = screen.getByText("Birovniki").closest("li") as HTMLElement
  expect(await within(mine).findByRole("button", { name: "Bajarildi deb belgilash" })).toBeTruthy()
  expect(within(foreign).queryByRole("button")).toBeNull()
  expect(within(foreign).getByRole("img", { name: "Bajarilmagan" })).toBeTruthy()
})

it("boshqa bitim ochilsa eski vazifalar yangi javob kelguncha ko'rinib turmaydi", async () => {
  const list = vi.spyOn(api.tasks, "list").mockImplementation((async (query: { dealId: string }) => ({
    tasks: [{ id: query.dealId, title: `Vazifa ${query.dealId}`, isDone: false, dueAt: null }],
  })) as never)
  const { rerender } = render(<DealTasksSection dealId="deal-1" dealTitle="Katta bitim" />)
  await screen.findByText("Vazifa deal-1")

  rerender(<DealTasksSection dealId="deal-2" dealTitle="Katta bitim" />)
  expect(screen.queryByText("Vazifa deal-1")).toBeNull()
  expect(await screen.findByText("Vazifa deal-2")).toBeTruthy()
  expect(list).toHaveBeenCalledTimes(2)
})

it("Escape faqat yangi vazifa formasini yopadi", async () => {
  vi.spyOn(api.tasks, "list").mockResolvedValue({ tasks: [] } as never)
  render(<DealTasksSection dealId="deal-1" dealTitle="Katta bitim" />)

  fireEvent.click(await screen.findByRole("button", { name: "Vazifa qo'shish" }))
  fireEvent.keyDown(screen.getByPlaceholderText("Nima qilinishi kerak?"), { key: "Escape" })
  expect(screen.queryByPlaceholderText("Nima qilinishi kerak?")).toBeNull()
})
