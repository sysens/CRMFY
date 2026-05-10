import type {
  ZernioInboxConversation,
  ZernioInboxMessage,
} from "@/lib/server/zernio-inbox-client"

type AvatarUrlValue = string | null | undefined

type AvatarPictureObject = {
  data?: {
    url?: AvatarUrlValue
  } | null
  url?: AvatarUrlValue
}

type AvatarProfileLike = {
  avatar?: AvatarUrlValue
  avatarUrl?: AvatarUrlValue
  avatar_url?: AvatarUrlValue
  imageUrl?: AvatarUrlValue
  image_url?: AvatarUrlValue
  picture?: AvatarUrlValue | AvatarPictureObject
  pictureUrl?: AvatarUrlValue
  picture_url?: AvatarUrlValue
  profileImageUrl?: AvatarUrlValue
  profile_image_url?: AvatarUrlValue
  profilePhoto?: AvatarUrlValue
  profilePicUrl?: AvatarUrlValue
  profilePicture?: AvatarUrlValue
  profilePictureUrl?: AvatarUrlValue
  profile_picture?: AvatarUrlValue
  profile_picture_url?: AvatarUrlValue
  profile_pic?: AvatarUrlValue
  profile_pic_hd?: AvatarUrlValue
  thumbnailUrl?: AvatarUrlValue
  thumbnail_url?: AvatarUrlValue
}

type AvatarParticipantLike = AvatarProfileLike & {
  facebookProfile?: AvatarProfileLike | null
  instagramProfile?: AvatarProfileLike | null
  participantPicture?: AvatarUrlValue
  participantProfilePic?: AvatarUrlValue
  participantProfilePicture?: AvatarUrlValue
  participant_picture?: AvatarUrlValue
}

type AvatarConversationLike = Omit<ZernioInboxConversation, "facebookProfile" | "instagramProfile"> &
  AvatarParticipantLike & {
    participant?: AvatarParticipantLike | null
    participants?: AvatarParticipantLike[] | null
  }

type AvatarMessageLike = ZernioInboxMessage &
  AvatarParticipantLike & {
    sender?: AvatarParticipantLike | null
    senderAvatar?: AvatarUrlValue
    senderAvatarUrl?: AvatarUrlValue
    senderPicture?: AvatarUrlValue
    senderProfilePic?: AvatarUrlValue
    senderProfilePicture?: AvatarUrlValue
    sender_avatar?: AvatarUrlValue
    sender_avatar_url?: AvatarUrlValue
    sender_picture?: AvatarUrlValue
    sender_profile_pic?: AvatarUrlValue
    sender_profile_picture?: AvatarUrlValue
  }

function firstNonEmpty(...values: Array<string | null | undefined>): string | null {
  for (const value of values) {
    const trimmed = value?.trim()
    if (trimmed) return trimmed
  }
  return null
}

function avatarFromPictureObject(value: AvatarProfileLike["picture"]): string | null {
  if (typeof value === "string") return firstNonEmpty(value)
  if (!value) return null

  return firstNonEmpty(value.url, value.data?.url)
}

function avatarFromProfileLikeObject(value: AvatarProfileLike): string | null {
  return firstNonEmpty(
    value.avatarUrl,
    value.avatar_url,
    value.avatar,
    value.imageUrl,
    value.image_url,
    value.profilePicUrl,
    value.profile_picture_url,
    value.profilePictureUrl,
    value.profileImageUrl,
    value.profile_image_url,
    value.profilePicture,
    value.profile_picture,
    value.profile_pic,
    value.profile_pic_hd,
    value.pictureUrl,
    value.picture_url,
    typeof value.picture === "string" ? value.picture : null,
    avatarFromPictureObject(value.picture),
    value.profilePhoto,
    value.thumbnailUrl,
    value.thumbnail_url
  )
}

function avatarFromParticipantRecord(participant: AvatarParticipantLike): string | null {
  const direct = firstNonEmpty(
    participant.participantPicture,
    participant.participant_picture,
    participant.participantProfilePicture,
    participant.participantProfilePic,
    avatarFromProfileLikeObject(participant)
  )
  if (direct) return direct

  if (participant.instagramProfile && !Array.isArray(participant.instagramProfile)) {
    const url = avatarFromProfileLikeObject(participant.instagramProfile)
    if (url) return url
  }
  if (participant.facebookProfile && !Array.isArray(participant.facebookProfile)) {
    const url = avatarFromProfileLikeObject(participant.facebookProfile)
    if (url) return url
  }
  return null
}

/** Zernio list- yoki detail-conversation javobidagi rasm (URL). */
export function participantAvatarUrlFromConversation(
  conversation: ZernioInboxConversation
): string | null {
  const raw = conversation as AvatarConversationLike

  const nestedParticipant =
    raw.participant && !Array.isArray(raw.participant)
      ? avatarFromParticipantRecord(raw.participant)
      : null

  let fromParticipants: string | null = null
  if (Array.isArray(raw.participants)) {
    for (const participant of raw.participants) {
      if (participant && !Array.isArray(participant)) {
        fromParticipants = avatarFromParticipantRecord(participant)
        if (fromParticipants) break
      }
    }
  }

  let instagramPicture: string | null = null
  const igRaw = conversation.instagramProfile
  if (igRaw && !Array.isArray(igRaw)) {
    instagramPicture = avatarFromProfileLikeObject(igRaw as AvatarProfileLike)
  }

  let facebookPicture: string | null = null
  const rawFb = raw.facebookProfile
  if (rawFb && !Array.isArray(rawFb)) {
    facebookPicture = avatarFromProfileLikeObject(rawFb)
  }

  const topLevel = firstNonEmpty(
    conversation.participantPicture,
    raw.participant_picture,
    raw.participantProfilePicture,
    raw.participantProfilePic,
    avatarFromProfileLikeObject(raw)
  )

  return firstNonEmpty(
    topLevel,
    nestedParticipant,
    fromParticipants,
    instagramPicture,
    facebookPicture
  )
}

/** Ayrim platformalarda rasm faqat xabar qatorida keladi. */
export function participantAvatarUrlFromMessages(messages: ZernioInboxMessage[]): string | null {
  for (const message of messages) {
    const raw = message as AvatarMessageLike
    const fromMessage = firstNonEmpty(
      raw.senderAvatarUrl,
      raw.senderAvatar,
      raw.sender_avatar_url,
      raw.sender_avatar,
      raw.senderPicture,
      raw.sender_picture,
      raw.sender_profile_pic,
      raw.senderProfilePicture,
      raw.sender_profile_picture,
      raw.senderProfilePic,
      avatarFromProfileLikeObject(raw)
    )
    if (fromMessage) return fromMessage

    if (raw.sender && !Array.isArray(raw.sender)) {
      const fromSender = avatarFromParticipantRecord(raw.sender)
      if (fromSender) return fromSender
    }
  }
  return null
}
