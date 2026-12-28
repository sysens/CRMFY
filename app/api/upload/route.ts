import { NextResponse } from "next/server"
import { withAuth } from "@/lib/server/api-handler"
import { generateUnguessableStorageSegment, uploadFile } from "@/lib/server/storage"
import { rateLimit, getIP } from "@/lib/server/rate-limit"
import { scanFile } from "@/lib/server/scanner"
import { logger } from "@/lib/server/logger"
import { enqueuePdfProcessingJob, type PdfEntityType } from "@/lib/server/pdf-processing"
import { readUploadedFileToBuffer } from "@/lib/server/upload/read-uploaded-file"
import {
  isAllowedUploadExtension,
  isAllowedUploadMimeType,
  isDangerousUploadExtension,
  MAX_UPLOAD_FILE_SIZE_BYTES,
} from "@/lib/shared/upload-policy"

export const runtime = "nodejs"

function isPdfEntityType(value: string): value is PdfEntityType {
  return value === "contact" || value === "deal" || value === "lead"
}

export const POST = withAuth(async (req, auth) => {
  const ip = getIP(req)
  const limiter = await rateLimit({
    key: `upload:${auth.user.id}:${ip}`,
    limit: 10,
    windowSeconds: 60,
  })

  if (!limiter.isAllowed) {
    return NextResponse.json(
      { error: `Too many upload attempts. Please try again in ${limiter.reset} seconds.` },
      { status: 429 }
    )
  }

  try {
    const requestStartedAt = Date.now()
    const formData = await req.formData()
    const formDataParsedAt = Date.now()
    const file = formData.get("file") as File | null
    const entityType = formData.get("entityType") as string | null
    const entityId = formData.get("entityId") as string | null
    const fieldDefinitionId = formData.get("fieldDefinitionId") as string | null

    if (!file) {
      return NextResponse.json({ error: "No file uploaded" }, { status: 400 })
    }

    if (file.size > MAX_UPLOAD_FILE_SIZE_BYTES) {
      return NextResponse.json({ error: "File too large (max 10MB)" }, { status: 400 })
    }

    const extensionIndex = file.name.lastIndexOf(".")
    const ext = extensionIndex >= 0 ? file.name.slice(extensionIndex).toLowerCase() : ""

    if (isDangerousUploadExtension(ext)) {
      return NextResponse.json({ error: "File type not allowed for security reasons" }, { status: 400 })
    }

    if (!isAllowedUploadExtension(ext)) {
      return NextResponse.json({ error: "Faqat JPG, PNG yoki PDF fayllarni yuklash mumkin" }, { status: 400 })
    }

    if (file.type && !isAllowedUploadMimeType(file.type)) {
      return NextResponse.json({ error: "Faqat JPG, PNG yoki PDF fayllarni yuklash mumkin" }, { status: 400 })
    }

    logger.info(
      {
        userId: auth.user.id,
        workspaceId: auth.workspace?.id,
        fileName: file.name,
        fileSize: file.size,
        fileType: file.type,
        formDataMs: formDataParsedAt - requestStartedAt,
      },
      "Upload request accepted",
    )

    const fileReadStartedAt = Date.now()
    const buffer = await readUploadedFileToBuffer(file, {
      maxBytes: MAX_UPLOAD_FILE_SIZE_BYTES,
    })
    const fileReadCompletedAt = Date.now()

    const scan = await scanFile(buffer, file.name)
    const scanCompletedAt = Date.now()
    if (!scan.safe) {
      return NextResponse.json({ error: scan.error || "Faylda xavf aniqlandi" }, { status: 400 })
    }

    const sanitizedName = file.name
      .replace(/[^a-zA-Z0-9.-]/g, "-")
      .replace(/-+/g, "-")

    // Object key'da 128-bit tasodifiy segment: public URL'larni (pasport, shartnoma) taxmin qilib
    // yoki sanab bo'lmaydi. Fayl nomi oxirgi segmentda qoladi (UI url.split('/').pop() bilan
    // ko'rsatadi), asl nom esa Content-Disposition/metadata'da saqlanadi.
    const filename = `uploads/${auth.workspace?.id || "public"}/${generateUnguessableStorageSegment()}/${sanitizedName || "file"}`
    const url = await uploadFile(buffer, filename, file.type, { originalFileName: file.name })
    const uploadCompletedAt = Date.now()

    logger.info(
      {
        userId: auth.user.id,
        workspaceId: auth.workspace?.id,
        fileName: file.name,
        fileSize: file.size,
        fileType: file.type,
        fileReadMs: fileReadCompletedAt - fileReadStartedAt,
        scanMs: scanCompletedAt - fileReadCompletedAt,
        storageUploadMs: uploadCompletedAt - scanCompletedAt,
        totalMs: uploadCompletedAt - requestStartedAt,
      },
      "Upload request completed",
    )

    if (file.type === "application/pdf" && entityType && entityId && auth.workspace && isPdfEntityType(entityType)) {
      await enqueuePdfProcessingJob({
        workspaceId: auth.workspace.id,
        fileUrl: url,
        storageKey: filename,
        fileName: file.name,
        entityType,
        entityId,
        fieldDefinitionId: fieldDefinitionId || undefined,
      })
    }

    return NextResponse.json({ 
      url, 
      processing: file.type === "application/pdf" && entityType && entityId 
    })
  } catch (error: unknown) {
    logger.error({ err: error }, "Upload error")
    const errorMessage = error instanceof Error ? error.message : "Upload failed"
    if (errorMessage.startsWith("UPLOAD_FILE_READ_TIMEOUT:")) {
      return NextResponse.json(
        { error: "Faylni o'qish vaqti tugadi. Iltimos, qayta urinib ko'ring." },
        { status: 408 }
      )
    }
    return NextResponse.json({ error: errorMessage }, { status: 500 })
  }
})
