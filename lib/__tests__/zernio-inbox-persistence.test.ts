import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/server/db", () => ({ prisma: {} }))

import {
  participantAvatarUrlFromConversation,
  participantDisplayNameFromConversation,
  participantUsernameFromConversation,
  zernioConversationWithSenderNameFallback,
  zernioContactNameFromConversation,
  zernioMessageContentFromMessage,
} from "@/lib/server/zernio-inbox-persistence"
import type { ZernioInboxConversation, ZernioInboxMessage } from "@/lib/server/zernio-inbox-client"
import { Provider } from "@/lib/shared/prisma-enums"

describe("zernio inbox avatar extraction", () => {
  it("reads the documented participantPicture field from list conversations", () => {
    const conversation = {
      id: "conv-1",
      platform: "facebook",
      accountId: "account-1",
      participantPicture: "https://scontent.fist1-2.fna.fbcdn.net/avatar.jpg",
    } satisfies ZernioInboxConversation

    expect(participantAvatarUrlFromConversation(conversation)).toBe(
      "https://scontent.fist1-2.fna.fbcdn.net/avatar.jpg"
    )
  })

  it("returns null when participantPicture is absent", () => {
    const conversation = {
      id: "conv-2",
      platform: "instagram",
      accountId: "account-1",
    } satisfies ZernioInboxConversation

    expect(participantAvatarUrlFromConversation(conversation)).toBeNull()
  })

  it("does not use instagramProfile as avatar fallback", () => {
    const conversation = {
      id: "conv-3",
      platform: "instagram",
      accountId: "account-1",
      instagramProfile: {
        profile_picture_url: "https://cdninstagram.com/avatar.jpg",
      },
    } satisfies ZernioInboxConversation

    expect(participantAvatarUrlFromConversation(conversation)).toBeNull()
  })
})

describe("zernio inbox contact naming", () => {
  it("ignores placeholder participant name and uses real participant username", () => {
    const conversation = {
      id: "conv-1",
      platform: "instagram",
      accountId: "account-1",
      participantName: "Instagram User",
      participantUsername: "real_username",
    } satisfies ZernioInboxConversation

    expect(participantDisplayNameFromConversation(conversation)).toBeNull()
    expect(participantUsernameFromConversation(conversation)).toBe("real_username")
    expect(zernioContactNameFromConversation(Provider.instagram, conversation)).toBe("real_username")
  })

  it("falls back to unique provider label when Zernio only returns generic Instagram User", () => {
    const conversation = {
      id: "340282366841710301244276137317075235734",
      platform: "instagram",
      accountId: "account-1",
      participantId: "340282366841710301244276137317075235734",
      participantName: "Instagram User",
    } satisfies ZernioInboxConversation

    expect(participantDisplayNameFromConversation(conversation)).toBeNull()
    expect(participantUsernameFromConversation(conversation)).toBeNull()
    expect(zernioContactNameFromConversation(Provider.instagram, conversation)).toBe("Instagram #235734")
  })

  it("uses incoming Zernio senderName when conversation participantName is generic", () => {
    const conversation = {
      id: "340282366841710301244276137317075235734",
      platform: "instagram",
      accountId: "account-1",
      participantId: "340282366841710301244276137317075235734",
      participantName: "Instagram User",
    } satisfies ZernioInboxConversation

    const enriched = zernioConversationWithSenderNameFallback(conversation, [
      {
        id: "msg-1",
        conversationId: conversation.id,
        accountId: "account-1",
        platform: "instagram",
        direction: "incoming",
        senderName: "Ali Ahmadaliyev",
      },
    ])

    expect(participantDisplayNameFromConversation(enriched)).toBe("Ali Ahmadaliyev")
    expect(zernioContactNameFromConversation(Provider.instagram, enriched)).toBe("Ali Ahmadaliyev")
  })

  it("uses documented Zernio sender.name object when senderName is absent", () => {
    const conversation = {
      id: "conv-6",
      platform: "facebook",
      accountId: "account-1",
      participantName: "Facebook User",
    } satisfies ZernioInboxConversation

    const enriched = zernioConversationWithSenderNameFallback(conversation, [
      {
        id: "msg-2",
        conversationId: conversation.id,
        accountId: "account-1",
        platform: "facebook",
        direction: "incoming",
        sender: { name: "Raximov 22297", userId: "user-1" },
      },
    ])

    expect(zernioContactNameFromConversation(Provider.facebook, enriched)).toBe("Raximov 22297")
  })
})

describe("zernio inbox media extraction", () => {
  it("uses top-level media fields when Zernio does not send attachments array", () => {
    const message = {
      id: "msg-media-1",
      conversationId: "conv-1",
      accountId: "account-1",
      platform: "instagram",
      direction: "incoming",
      mediaUrl: "https://cdn.zernio.example/media/image-1.jpg",
      contentType: "image/jpeg",
    } satisfies ZernioInboxMessage

    expect(zernioMessageContentFromMessage(message)).toEqual({
      text: "[Image]",
      mediaUrl: "https://cdn.zernio.example/media/image-1.jpg",
      mediaType: "image/jpeg",
    })
  })

  it("uses attachment URL aliases instead of falling back to media-only text", () => {
    const message = {
      id: "msg-media-2",
      conversationId: "conv-1",
      accountId: "account-1",
      platform: "instagram",
      direction: "incoming",
      attachments: [
        {
          mediaUrl: "https://cdn.zernio.example/media/video-1.mp4",
          mediaType: "video",
        },
      ],
    } satisfies ZernioInboxMessage

    expect(zernioMessageContentFromMessage(message)).toEqual({
      text: "[Video]",
      mediaUrl: "https://cdn.zernio.example/media/video-1.mp4",
      mediaType: "video/mp4",
    })
  })

  it("infers Instagram videos from file-like Zernio attachments", () => {
    const message = {
      id: "msg-media-3",
      conversationId: "conv-1",
      accountId: "account-1",
      platform: "instagram",
      direction: "incoming",
      attachments: [
        {
          type: "file",
          filename: "instagram-video.mp4",
          downloadUrl: "https://cdn.zernio.example/download?id=video",
        },
      ],
    } satisfies ZernioInboxMessage

    expect(zernioMessageContentFromMessage(message)).toEqual({
      text: "[Video]",
      mediaUrl: "https://cdn.zernio.example/download?id=video",
      mediaType: "video/mp4",
    })
  })

  it("prefers direct media aliases over Instagram permalink URLs", () => {
    const message = {
      id: "msg-media-4",
      conversationId: "conv-1",
      accountId: "account-1",
      platform: "instagram",
      direction: "incoming",
      attachments: [
        {
          type: "file",
          url: "https://www.instagram.com/reel/DXWlaMdDQaC/",
          downloadUrl: "https://cdn.zernio.example/video.mp4",
          filename: "video.mp4",
        },
      ],
    } satisfies ZernioInboxMessage

    expect(zernioMessageContentFromMessage(message)).toEqual({
      text: "[Video]",
      mediaUrl: "https://cdn.zernio.example/video.mp4",
      mediaType: "video/mp4",
    })
  })

  it("does not persist Instagram post pages as playable media URLs", () => {
    const message = {
      id: "msg-media-5",
      conversationId: "conv-1",
      accountId: "account-1",
      platform: "instagram",
      direction: "incoming",
      attachments: [
        {
          mediaType: "video",
          url: "https://www.instagram.com/reel/DVT25sQAqQ9/",
        },
      ],
    } satisfies ZernioInboxMessage

    expect(zernioMessageContentFromMessage(message)).toEqual({
      text: "[Video]",
      mediaUrl: null,
      mediaType: "video/mp4",
    })
  })
})
