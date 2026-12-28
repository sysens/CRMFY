import { createHash, timingSafeEqual } from "node:crypto"
import { z } from "zod"

/**
 * Ichki (server-to-server) so'rov sirini doimiy vaqtda solishtiradi.
 * Ikkala qiymat SHA-256 digest ga keltiriladi — `timingSafeEqual` teng uzunlikdagi
 * buferlarni talab qiladi va uzunlik farqi ham sizib chiqmaydi.
 */
export function isValidInternalSecret(provided: unknown, expected: string | undefined | null): boolean {
  if (typeof provided !== "string" || provided.length === 0) return false
  if (typeof expected !== "string" || expected.length === 0) return false

  const providedDigest = createHash("sha256").update(provided, "utf8").digest()
  const expectedDigest = createHash("sha256").update(expected, "utf8").digest()
  return timingSafeEqual(providedDigest, expectedDigest)
}

const httpUrlSchema = z
  .string()
  .trim()
  .min(1)
  .max(4096)
  .url()
  .refine((value) => {
    try {
      const protocol = new URL(value).protocol
      return protocol === "https:" || protocol === "http:"
    } catch {
      return false
    }
  }, "media.url must be an http(s) URL")

export const whatsAppSendMediaSchema = z.object({
  url: httpUrlSchema,
  mediaType: z.string().trim().min(1).max(255),
  fileName: z
    .string()
    .trim()
    .max(255)
    .nullish()
    .transform((value) => (value ? value : undefined)),
})

export const whatsAppSendRequestSchema = z
  .object({
    channelAccountId: z.string().trim().min(1).max(128),
    chatId: z.string().trim().min(1).max(256),
    text: z.string().max(65_536).optional().default(""),
    media: whatsAppSendMediaSchema.nullish(),
  })
  .refine((body) => body.text.trim().length > 0 || Boolean(body.media), {
    message: "text or media is required",
    path: ["text"],
  })

export type WhatsAppSendRequest = z.infer<typeof whatsAppSendRequestSchema>
