import { NextResponse } from "next/server"
import { withAuth } from "@/lib/server/api-handler"
import { uploadFile } from "@/lib/server/storage"
import { rateLimit, getIP } from "@/lib/server/rate-limit"
import { scanFile } from "@/lib/server/scanner"
import { logger } from "@/lib/server/logger"
import { enqueuePdfProcessingJob, type PdfEntityType } from "@/lib/server/pdf-processing"
import {
  isAllowedUploadExtension,
  isAllowedUploadMimeType,
  isDangerousUploadExtension,
  MAX_UPLOAD_FILE_SIZE_BYTES,
} from "@/lib/shared/upload-policy"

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
    const formData = await req.formData()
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

    const bytes = await file.arrayBuffer()
    const buffer = Buffer.from(bytes)

    const scan = await scanFile(buffer, file.name)
    if (!scan.safe) {
      return NextResponse.json({ error: scan.error || "Faylda xavf aniqlandi" }, { status: 400 })
    }

    const sanitizedName = file.name
      .replace(/[^a-zA-Z0-9.-]/g, "-")
      .replace(/-+/g, "-")

    const filename = `uploads/${auth.workspace?.id || "public"}/${Date.now()}-${sanitizedName}`
    const url = await uploadFile(buffer, filename, file.type)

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
    return NextResponse.json({ error: errorMessage }, { status: 500 })
  }
})
