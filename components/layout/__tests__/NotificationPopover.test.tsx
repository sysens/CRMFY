import { afterEach, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import "@testing-library/jest-dom"

import { NotificationPopover, type HeaderNotification } from "@/components/layout/NotificationPopover"

afterEach(cleanup)

const today = new Date()
today.setHours(9, 5, 0, 0)

const notifications: HeaderNotification[] = Array.from({ length: 12 }, (_, index) => ({
  id: `n${index}`,
  title: `Xabar ${index}`,
  message: "matn",
  ts: index === 0 ? today.toISOString() : "2026-01-15T09:05:00",
  isRead: true,
}))

const open = (overrides: Partial<React.ComponentProps<typeof NotificationPopover>> = {}) => {
  render(
    <NotificationPopover
      notifications={notifications}
      onLoadOlder={null}
      onMarkAllAsRead={vi.fn()}
      onNotificationClick={vi.fn()}
      unreadCount={0}
      {...overrides}
    />
  )
  fireEvent.click(screen.getByRole("button", { name: /^Bildirishnomalar/ }))
}

it("lists every loaded notification as a button, with the time of day", () => {
  const onNotificationClick = vi.fn()
  open({ onNotificationClick })

  const items = screen.getAllByRole("button", { name: /Xabar \d+/ })
  expect(items).toHaveLength(12)
  expect(items[0]).toHaveTextContent(/^Xabar 009:05/)
  expect(items[1].textContent).toMatch(/15.*09:05/)
  expect(screen.queryByText("Eskiroqlarini ko'rsatish")).not.toBeInTheDocument()

  fireEvent.click(items[11])
  expect(onNotificationClick).toHaveBeenCalledWith(notifications[11])
})

it("loads older notifications on request and closes on Escape", async () => {
  const onLoadOlder = vi.fn(async () => {})
  open({ onLoadOlder })

  fireEvent.click(screen.getByText("Eskiroqlarini ko'rsatish"))
  expect(onLoadOlder).toHaveBeenCalledTimes(1)
  await screen.findByText("Eskiroqlarini ko'rsatish")

  fireEvent.keyDown(document.body, { key: "Escape", code: "Escape" })
  await waitFor(() => expect(screen.queryByText("Xabar 0")).not.toBeInTheDocument())
})
