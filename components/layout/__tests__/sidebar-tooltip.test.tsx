import "@testing-library/jest-dom"
import { act, cleanup, render, screen } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"

import { SidebarMenuButton, SidebarProvider } from "@/components/animate-ui/components/radix/sidebar"

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it("names a menu icon when the collapsed menu gets keyboard focus", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }))
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
  render(
    <SidebarProvider defaultOpen={false}>
      <SidebarMenuButton tooltip="Bitimlar">
        <svg />
      </SidebarMenuButton>
    </SidebarProvider>
  )

  act(() => screen.getByRole("button").focus())
  expect(await screen.findByRole("tooltip")).toHaveTextContent("Bitimlar")
})
