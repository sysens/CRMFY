import { Prisma } from "@prisma/client"

import { prisma } from "./db"
import { logger } from "./logger"
import { createQueue } from "./queue"
import { deleteFile, normalizePublicFileUrl, resolveStoredObjectKey } from "./storage"

export const STORED_FILE_CLEANUP_QUEUE = "stored-file-cleanup"

export type StoredFileCleanupJob = {
  workspaceId: string
  keys: string[]
}

const KEYS_PER_JOB = 50
const MAX_ATTEMPTS = 5

const storedFileCleanupQueue = createQueue<StoredFileCleanupJob>(STORED_FILE_CLEANUP_QUEUE)

/**
 * Faqat shu workspace yuklagan fayllar va kontakt rasmlari o'chirilishi mumkin. Qo'ng'iroq yozuvlari
 * (`sip-recordings/`, `utel-recordings/`, `telegram-recordings/`) va suhbat fayllari boshqa papkalarda — ular hech qachon tushmaydi.
 */
function toDeletableKey(value: string, workspaceId: string): string | null {
  const publicDomain = process.env.R2_PUBLIC_DOMAIN?.trim().replace(/\/+$/, "")
  const url = normalizePublicFileUrl(value)
  // Begona havolaning yo'li bizning kalitga o'xshab qolishi mumkin
  if (!publicDomain || !url?.startsWith(`${publicDomain}/`)) return null

  const key = resolveStoredObjectKey(url)
  const segments = key.split("/")
  // Ombor `..` ni yig'ishtirsa, kalit begona papkaga olib borardi. \ va " JSON matnida boshqacha yoziladi:
  // bunday kalitning boshqa joyda ishlatilayotgani topilmay qolardi
  if (segments.includes("..") || segments.includes(".") || /[\\"\u0000-\u001f\u007f]/.test(key)) return null
  const [root, second, third] = segments
  const isUpload = root === "uploads" && second === workspaceId
  const isContactAvatar = root === workspaceId && third === "avatars"
  return isUpload || isContactAvatar ? key : null
}

/** Maydon qiymatidagi (matn yoki istalgan chuqurlikdagi JSON) o'chirsa bo'ladigan fayllar kalitlari */
export function collectDeletableKeys(values: unknown[], workspaceId: string): string[] {
  const keys = new Set<string>()
  const visit = (value: unknown) => {
    if (typeof value === "string") {
      const key = toDeletableKey(value, workspaceId)
      if (key) keys.add(key)
    } else if (value && typeof value === "object") {
      Object.values(value).forEach(visit)
    }
  }
  values.forEach(visit)
  return [...keys]
}

/** O'chirish tranzaksiyasi yakunlangandan KEYIN chaqiriladi: bekor bo'lgan o'chirish faylni olib ketmasin. */
export async function scheduleStoredFileCleanup(workspaceId: string, keys: string[] = []): Promise<void> {
  for (let start = 0; start < keys.length; start += KEYS_PER_JOB) {
    const chunk = keys.slice(start, start + KEYS_PER_JOB)
    try {
      await storedFileCleanupQueue.add("delete-files", { workspaceId, keys: chunk }, { maxAttempts: MAX_ATTEMPTS })
    } catch (err) {
      // Yozuv allaqachon o'chgan, kalit boshqa joyda qolmaydi: qo'lda o'chirish uchun log'da saqlanadi
      logger.error({ err, workspaceId, keys: chunk }, "[stored-files] could not schedule file deletion")
    }
  }
}

/**
 * Bitta fayl lid, kontakt va bitimda (nusxalanganda) yoki yuborilgan xabarda ham ishlatilishi mumkin.
 * Kontaktlar barcha workspace bo'yicha tekshiriladi: Telegram rasmi keshi umumiy, shu bois bitta rasm
 * boshqa workspace kontaktiga ham yozilishi mumkin.
 */
async function findKeysInUse(workspaceId: string, keys: string[]): Promise<Set<string>> {
  const rows = await prisma.$queryRaw<Array<{ key: string }>>(Prisma.sql`
    SELECT DISTINCT key FROM (
      SELECT concat_ws(' ', "valueString", "valueJson"::text) AS value
        FROM "CustomFieldValue" WHERE "workspaceId" = ${workspaceId}
      UNION ALL SELECT "mediaUrl" FROM "Message" WHERE "workspaceId" = ${workspaceId} AND "mediaUrl" IS NOT NULL
      UNION ALL SELECT "avatarUrl" FROM "Contact" WHERE "avatarUrl" IS NOT NULL
      UNION ALL SELECT concat_ws(' ', "avatarUrl", "dashboardConfig"::text) FROM "User"
      UNION ALL SELECT concat_ws(' ', "logoUrl", "brochurePdfUrl") FROM "University" WHERE "workspaceId" = ${workspaceId}
      UNION ALL SELECT concat_ws(' ', "fileUrl", "publicUrl", "valuesJson"::text, "detailsSnapshotJson"::text)
        FROM "CrmDocument" WHERE "workspaceId" = ${workspaceId}
      UNION ALL SELECT "valuesJson"::text FROM "CrmEntityDetails" WHERE "workspaceId" = ${workspaceId}
      UNION ALL SELECT "metadataJson"::text FROM "InternalChatMessage" WHERE "workspaceId" = ${workspaceId}
      UNION ALL SELECT "metadataJson"::text FROM "InternalFeedPost" WHERE "workspaceId" = ${workspaceId}
      UNION ALL SELECT "configJson"::text FROM "AutomationAction" WHERE "workspaceId" = ${workspaceId}
      UNION ALL SELECT node."config"::text FROM "WorkflowNode" AS node
        JOIN "Workflow" AS flow ON flow."id" = node."workflowId" WHERE flow."workspaceId" = ${workspaceId}
    ) AS refs
    JOIN unnest(${keys}::text[]) AS key ON strpos(value, key) > 0
  `)
  return new Set(rows.map((row) => row.key))
}

export async function processStoredFileCleanupJob({ workspaceId, keys }: StoredFileCleanupJob): Promise<void> {
  const inUse = await findKeysInUse(workspaceId, keys)
  let deleted = 0
  let failure: unknown

  for (const key of keys) {
    if (inUse.has(key)) continue
    try {
      await deleteFile(key)
      deleted += 1
    } catch (err) {
      failure ??= err
    }
  }

  logger.info({ workspaceId, deleted, stillUsed: inUse.size }, "[stored-files] cleanup finished")
  // Navbat qayta uradi; allaqachon o'chgan faylni yana o'chirish xato bermaydi
  if (failure) throw failure
}
