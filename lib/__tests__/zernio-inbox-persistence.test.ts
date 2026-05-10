import { describe, expect, it } from "vitest"

import {
  participantAvatarUrlFromConversation,
  participantAvatarUrlFromMessages,
} from "@/lib/server/zernio-inbox-persistence"
import type {
  ZernioInboxConversation,
  ZernioInboxMessage,
} from "@/lib/server/zernio-inbox-client"

describe("zernio inbox avatar extraction", () => {
  it("reads Meta avatar from top-level profilePicture", () => {
    const conversation = {
      id: "conv-1",
      platform: "facebook",
      accountId: "account-1",
      profilePicture: "https://scontent.fist1-2.fna.fbcdn.net/avatar.jpg",
    } satisfies ZernioInboxConversation & { profilePicture: string }

    expect(participantAvatarUrlFromConversation(conversation)).toBe(
      "https://scontent.fist1-2.fna.fbcdn.net/avatar.jpg"
    )
  })

  it("reads Facebook Graph picture.data.url", () => {
    const conversation = {
      id: "conv-2",
      platform: "facebook",
      accountId: "account-1",
      facebookProfile: {
        picture: {
          data: {
            url: "https://graph.facebook.com/user/picture",
          },
        },
      },
    } satisfies ZernioInboxConversation

    expect(participantAvatarUrlFromConversation(conversation)).toBe(
      "https://graph.facebook.com/user/picture"
    )
  })

  it("falls back to sender avatar fields from messages", () => {
    const messages = [
      {
        id: "message-1",
        conversationId: "conv-3",
        accountId: "account-1",
        platform: "instagram",
        senderAvatarUrl: "https://scontent.cdninstagram.com/avatar.jpg",
      } satisfies ZernioInboxMessage & { senderAvatarUrl: string },
    ]

    expect(participantAvatarUrlFromMessages(messages)).toBe(
      "https://scontent.cdninstagram.com/avatar.jpg"
    )
  })
})
