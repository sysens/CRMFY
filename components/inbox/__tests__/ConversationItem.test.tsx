import { render, screen } from "@testing-library/react"
import { expect, it } from "vitest"

import { ConversationItem } from "@/components/inbox/ConversationItem"
import { describeContactStatus } from "@/components/inbox/shared"
import type { Conversation } from "@/lib/types/inbox"

const conversation = (status: string): Conversation => ({
  id: "conv-1",
  externalChatId: "1",
  unreadCount: 0,
  lastMessageAt: "2026-01-01T10:00:00.000Z",
  contact: null,
  deal: null,
  channel: null,
  lastMessage: { id: "m-1", text: "Salom", direction: "out", status, createdAt: "2026-01-01T10:00:00.000Z" },
})

it.each([
  ["failed", 1],
  ["sent", 0],
])("marks an undelivered last message in the chat list: %s", (status, marks) => {
  render(
    <ConversationItem
      conversation={conversation(status)}
      isActive={false}
      onClick={() => {}}
      onAction={() => {}}
      canEdit={false}
      canDelete={false}
    />
  )

  expect(screen.queryAllByRole("img", { name: "Yuborilmadi" })).toHaveLength(marks)
})

it("describes when the customer was last seen", () => {
  const minutesFromNow = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString()

  expect(describeContactStatus(undefined)).toEqual({ isOnline: false, label: null })
  expect(describeContactStatus({ isOnline: false, lastSeenPeriod: "recently" }).label).toBe("Yaqinda kirgan")
  expect(describeContactStatus({ isOnline: true, lastSeenAt: minutesFromNow(5) })).toEqual({ isOnline: true, label: "Onlayn" })

  const expired = describeContactStatus({ isOnline: true, lastSeenAt: minutesFromNow(-10) })
  expect(expired.isOnline).toBe(false)
  expect(expired.label).toBe("10 minut oldin")
})
