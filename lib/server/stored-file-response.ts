import { NextResponse } from "next/server"

import { buildContentDisposition, openStoredFile } from "@/lib/server/storage"

// Mijoz yuborgan HTML yoki SVG bizning domenda sahifa bo'lib ochilmasin: faqat xavfsiz turlar ko'rsatiladi
const INLINE_CONTENT_TYPE = /^(?:image\/(?!svg)|audio\/|video\/|application\/pdf|text\/plain)/i

function getContentType(key: string, storedType: string | undefined): string {
  if (storedType && INLINE_CONTENT_TYPE.test(storedType)) return storedType
  const normalizedKey = key.toLowerCase()
  if (normalizedKey.endsWith(".jpg") || normalizedKey.endsWith(".jpeg")) return "image/jpeg"
  if (normalizedKey.endsWith(".png")) return "image/png"
  if (normalizedKey.endsWith(".webp")) return "image/webp"
  if (normalizedKey.endsWith(".gif")) return "image/gif"
  if (normalizedKey.endsWith(".pdf")) return "application/pdf"
  return "application/octet-stream"
}

/** Ombordagi faylni saytning o'zidan beradi. Faylni ko'rish huquqini chaqiruvchi tekshiradi. */
export async function storedFileResponse(key: string, range: string | null): Promise<NextResponse> {
  let file: Awaited<ReturnType<typeof openStoredFile>>
  try {
    file = await openStoredFile(key, range)
  } catch (error) {
    if (error instanceof Error && error.name === "InvalidRange") {
      return new NextResponse(null, { status: 416 })
    }
    if (error instanceof Error && error.name === "NoSuchKey") {
      return NextResponse.json({ error: "Fayl topilmadi. U o'chirilgan bo'lishi mumkin." }, { status: 404 })
    }
    throw error
  }

  return new NextResponse(file.body, {
    status: file.contentRange ? 206 : 200,
    headers: {
      "Accept-Ranges": "bytes",
      "Cache-Control": "private, max-age=86400",
      "Content-Disposition": file.contentDisposition ?? buildContentDisposition(key.split("/").pop() ?? key),
      "Content-Type": getContentType(key, file.contentType),
      ...(file.contentLength === undefined ? {} : { "Content-Length": String(file.contentLength) }),
      ...(file.contentRange ? { "Content-Range": file.contentRange } : {}),
      "X-Content-Type-Options": "nosniff",
    },
  })
}
