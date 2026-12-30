import { useState } from "react"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"

import { AutomationCatalogPanel } from "./AutomationCatalogPanel"
import type { AutomationCatalogGroup, AutomationCatalogGroupKey, AutomationCatalogItem } from "./types"

const groups = [
  { key: "new", title: "Yangi", description: "" },
  { key: "payment", title: "To‘lov", description: "" },
] as unknown as AutomationCatalogGroup[]
const items = [
  { id: "1", kind: "rule", groupKey: "new", title: "SMS yuborish", description: "" },
  { id: "2", kind: "rule", groupKey: "payment", title: "Hisob-faktura", description: "" },
] as unknown as AutomationCatalogItem[]

function Harness() {
  const [group, setGroup] = useState(groups[0].key as AutomationCatalogGroupKey)
  const [query, setQuery] = useState("")
  return (
    <AutomationCatalogPanel
      groups={groups}
      items={items}
      activeGroup={group}
      searchQuery={query}
      onGroupChange={setGroup}
      onSearchChange={setQuery}
      onSelectItem={vi.fn()}
    />
  )
}

afterEach(cleanup)

it("searches every group and leaves the search when a group is chosen", () => {
  render(<Harness />)
  const search = screen.getByRole<HTMLInputElement>("textbox", { name: "Robot yoki trigger qidirish" })
  expect(screen.queryByText("Hisob-faktura")).toBeNull()

  fireEvent.change(search, { target: { value: "hisob" } })
  expect(screen.getByText("Hisob-faktura")).toBeTruthy()
  expect(screen.queryByText("SMS yuborish")).toBeNull()

  fireEvent.click(screen.getByRole("button", { name: "Yangi" }))
  expect(search.value).toBe("")
  expect(screen.getByText("SMS yuborish")).toBeTruthy()
})
