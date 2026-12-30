import { z } from "zod"

const photoSizeSchema = z.object({
  file_id: z.string(),
  file_unique_id: z.string(),
  width: z.number(),
  height: z.number(),
  file_size: z.number().optional(),
})

const voiceSchema = z.object({
  file_id: z.string(),
  file_unique_id: z.string(),
  duration: z.number(),
  mime_type: z.string().optional(),
  file_size: z.number().optional(),
})

const audioSchema = z.object({
  file_id: z.string(),
  file_unique_id: z.string(),
  duration: z.number(),
  performer: z.string().optional(),
  title: z.string().optional(),
  mime_type: z.string().optional(),
  file_size: z.number().optional(),
})

const videoSchema = z.object({
  file_id: z.string(),
  file_unique_id: z.string(),
  width: z.number(),
  height: z.number(),
  duration: z.number(),
  mime_type: z.string().optional(),
  file_size: z.number().optional(),
})

const documentSchema = z.object({
  file_id: z.string(),
  file_unique_id: z.string(),
  file_name: z.string().optional(),
  mime_type: z.string().optional(),
  file_size: z.number().optional(),
})

const animationSchema = z.object({
  file_id: z.string(),
  file_unique_id: z.string(),
  width: z.number(),
  height: z.number(),
  duration: z.number(),
  mime_type: z.string().optional(),
  file_size: z.number().optional(),
})

const videoNoteSchema = z.object({
  file_id: z.string(),
  file_unique_id: z.string(),
  length: z.number(),
  duration: z.number(),
  file_size: z.number().optional(),
})

const stickerSchema = z.object({
  file_id: z.string(),
  file_unique_id: z.string(),
  width: z.number(),
  height: z.number(),
  is_animated: z.boolean().optional(),
  is_video: z.boolean().optional(),
  emoji: z.string().optional(),
  file_size: z.number().optional(),
})

const locationSchema = z.object({
  latitude: z.number(),
  longitude: z.number(),
})

const venueSchema = z.object({
  location: locationSchema,
  title: z.string(),
  address: z.string(),
})

const contactSchema = z.object({
  phone_number: z.string(),
  first_name: z.string().optional(),
  last_name: z.string().optional(),
  user_id: z.number().optional(),
})

export const telegramUpdateSchema = z.object({
  update_id: z.number(),
  message: z
    .object({
      message_id: z.number(),
      date: z.number(),
      text: z.string().optional(),
      caption: z.string().optional(),
      media_group_id: z.string().optional(),
      photo: z.array(photoSizeSchema).optional(),
      video: videoSchema.optional(),
      document: documentSchema.optional(),
      animation: animationSchema.optional(),
      video_note: videoNoteSchema.optional(),
      voice: voiceSchema.optional(),
      audio: audioSchema.optional(),
      sticker: stickerSchema.optional(),
      contact: contactSchema.optional(),
      location: locationSchema.optional(),
      venue: venueSchema.optional(),
      chat: z.object({
        id: z.number(),
        type: z.string().optional(),
        username: z.string().optional(),
        first_name: z.string().optional(),
        last_name: z.string().optional(),
      }),
      from: z
        .object({
          id: z.number(),
          username: z.string().optional(),
          first_name: z.string().optional(),
          last_name: z.string().optional(),
        })
        .optional(),
    })
    .optional(),
})

export type TelegramUpdate = z.infer<typeof telegramUpdateSchema>
export type TelegramMessage = NonNullable<TelegramUpdate["message"]>
