import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, expect, it, vi } from "vitest"

const canOpen = vi.hoisted(() => vi.fn())
vi.mock("../../_lib/dashboard-permissions", () => ({
  canOpenDashboardResource: canOpen,
  PermissionDeniedCard: ({ title }: { title: string }) => <p>{`${title}: ruxsat yo'q`}</p>,
}))
vi.mock("@/components/tasks/TasksPage", () => ({ TasksPage: () => <p>doska</p> }))
vi.mock("@/components/workflows/PendingWorkflowRequests", () => ({ PendingWorkflowRequests: () => <p>so'rovlar</p> }))

import Tasks from "../page"

beforeEach(() => canOpen.mockReset())

it.each([
  [true, "doska"],
  [false, "Vazifalar: ruxsat yo&#x27;q"],
])("tasks:view %s -> %s, workflow requests always stay reachable", async (allowed, expected) => {
  canOpen.mockResolvedValue(allowed)
  const html = renderToStaticMarkup(await Tasks())

  expect(canOpen).toHaveBeenCalledWith("tasks")
  expect(html).toContain(expected)
  expect(html).toContain("so&#x27;rovlar")
  expect(html.includes("doska")).toBe(allowed)
})
