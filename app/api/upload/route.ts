import { NextResponse } from "next/server"
import { withAuth } from "@/lib/server/api-handler"
import { generateUnguessableStorageSegment, uploadFile } from "@/lib/server/storage"
import { rateLimit, getIP } from "@/lib/server/rate-limit"
import { scanFile } from "@/lib/server/scanner"
import { logger } from "@/lib/server/logger"
import { readUploadedFileToBuffer } from "@/lib/server/upload/read-uploaded-file"
import {
  isAllowedUploadExtension,
  isAllowedUploadMimeType,
  isDangerousUploadExtension,
  MAX_UPLOAD_FILE_SIZE_BYTES,
} from "@/lib/shared/upload-policy"

export const runtime = "nodejs"

export const POST = withAuth(async (req, auth) => {
  const ip = getIP(req)
  const limiter = await rateLimit({
    key: `upload:${auth.user.id}:${ip}`,
    // Bitta xabar ko'p faylli bo'lishi mumkin, har bir fayl alohida so'rov.
    limit: 60,
    windowSeconds: 60,
  })

  if (!limiter.isAllowed) {
    return NextResponse.json(
      { error: `Juda ko'p fayl yuklandi. ${limiter.reset} soniyadan keyin qayta urinib ko'ring.` },
      { status: 429 }
    )
  }

  // Bundan katta so'rovni Next qirqib qo'yadi va forma o'qilmaydi; 1 MB — fayl atrofidagi forma uchun
  if (Number(req.headers.get("content-length")) > MAX_UPLOAD_FILE_SIZE_BYTES + 1024 * 1024) {
    return NextResponse.json({ error: "Fayl hajmi juda katta (maksimum 10MB)" }, { status: 400 })
  }

  try {
    const requestStartedAt = Date.now()
    const formData = await req.formData()
    const formDataParsedAt = Date.now()
    const file = formData.get("file") as File | null

    if (!file) {
      return NextResponse.json({ error: "Fayl tanlanmagan" }, { status: 400 })
    }

    if (file.size > MAX_UPLOAD_FILE_SIZE_BYTES) {
      return NextResponse.json({ error: "Fayl hajmi juda katta (maksimum 10MB)" }, { status: 400 })
    }

    const extensionIndex = file.name.lastIndexOf(".")
    const ext = extensionIndex >= 0 ? file.name.slice(extensionIndex).toLowerCase() : ""

    if (isDangerousUploadExtension(ext)) {
      return NextResponse.json({ error: "Bunday turdagi fayllarni yuklash xavfsizlik nuqtai nazaridan taqiqlangan" }, { status: 400 })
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

    return NextResponse.json({ url })
  } catch (error: unknown) {
    logger.error({ err: error }, "Upload error")
    if (error instanceof Error && error.message.startsWith("UPLOAD_FILE_READ_TIMEOUT:")) {
      return NextResponse.json(
        { error: "Faylni o'qish vaqti tugadi. Iltimos, qayta urinib ko'ring." },
        { status: 408 }
      )
    }
    return NextResponse.json({ error: "Faylni yuklab bo'lmadi. Qayta urinib ko'ring." }, { status: 500 })
  }
})
