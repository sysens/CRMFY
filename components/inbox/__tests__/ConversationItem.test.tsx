import { render, screen } from "@testing-library/react"
import { expect, it } from "vitest"

import { ConversationItem } from "@/components/inbox/ConversationItem"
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
