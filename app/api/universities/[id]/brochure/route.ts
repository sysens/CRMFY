import { NextRequest, NextResponse } from "next/server"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { prisma } from "@/lib/server/db"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { forbidden, notFound } from "@/lib/server/responses"
import { canReadStorageKey, downloadFile, resolveStoredObjectKey } from "@/lib/server/storage"

type Params = { id: string }
type ContentDispositionMode = "inline" | "attachment"

export const runtime = "nodejs"

function getDispositionMode(req: NextRequest): ContentDispositionMode {
  const mode = new URL(req.url).searchParams.get("disposition")
  return mode === "attachment" ? "attachment" : "inline"
}

function sanitizeAsciiFileName(fileName: string): string {
  const normalized = fileName
    .trim()
    .replace(/\.pdf$/i, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")

  return `${normalized || "university-brochure"}.pdf`
}

function buildContentDisposition(mode: ContentDispositionMode, fileName: string): string {
  const asciiFileName = sanitizeAsciiFileName(fileName)
  const encodedFileName = encodeURIComponent(fileName.endsWith(".pdf") ? fileName : `${fileName}.pdf`)
  return `${mode}; filename="${asciiFileName}"; filename*=UTF-8''${encodedFileName}`
}

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
  if (!(await hasResourceActionForAuth(auth, "universities", "view"))) {
    return forbidden("Missing permission: universities:view")
  }

  const university = await prisma.university.findFirst({
    where: { id: params?.id, workspaceId: auth.workspace.id },
    select: {
      brochurePdfUrl: true,
      brochurePdfFileName: true,
    },
  })

  if (!university?.brochurePdfUrl) {
    return notFound("Universitet PDF fayli topilmadi")
  }

  // Havola so'rov tanasidan saqlanadi: boshqa workspace faylini ko'rsatib qo'ygan bo'lishi mumkin
  const storageKey = resolveStoredObjectKey(university.brochurePdfUrl)
  if (!canReadStorageKey(storageKey, auth.workspace.id)) {
    return notFound("Universitet PDF fayli topilmadi")
  }

  let fileBuffer: Buffer
  try {
    fileBuffer = await downloadFile(storageKey)
  } catch {
    return notFound("Universitet PDF fayli storage ichida topilmadi")
  }

  const fileName = university.brochurePdfFileName || "university-brochure.pdf"
  const mode = getDispositionMode(req)

  return new NextResponse(new Uint8Array(fileBuffer), {
    headers: {
      "Cache-Control": "private, max-age=60",
      "Content-Disposition": buildContentDisposition(mode, fileName),
      "Content-Length": String(fileBuffer.byteLength),
      "Content-Type": "application/pdf",
      "X-Content-Type-Options": "nosniff",
    },
  })
}, { requiredModule: "education" })
