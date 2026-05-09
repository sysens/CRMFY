import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { withAuth } from "@/lib/server/api-handler"
import { prisma } from "@/lib/server/db"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { validateCsrfToken } from "@/lib/server/csrf"
import { uploadZernioMediaFile } from "@/lib/server/zernio-inbox-actions"
import { Provider } from "@/lib/shared/prisma-enums"
import {
  isAllowedUploadMimeType,
  MAX_UPLOAD_FILE_SIZE_BYTES,
} from "@/lib/shared/upload-policy"

const requestSchema = z.object({
  channelAccountId: z.string().trim().min(1).optional(),
  platform: z.enum(["instagram", "facebook"]).optional(),
})

const PLATFORM_PROVIDER: Record<"instagram" | "facebook", Provider> = {
  instagram: Provider.instagram,
  facebook: Provider.facebook,
}

export const POST = withAuth(async (req: NextRequest, auth) => {
  if (!(await hasResourceActionForAuth(auth, "inbox", "create"))) {
    return NextResponse.json({ error: "Missing permission: inbox:create" }, { status: 403 })
  }

  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  const formData = await req.formData()
  const file = formData.get("file")
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "No file uploaded" }, { status: 400 })
  }
  if (file.size > MAX_UPLOAD_FILE_SIZE_BYTES) {
    return NextResponse.json({ error: "File too large" }, { status: 400 })
  }
  if (file.type && !isAllowedUploadMimeType(file.type)) {
    return NextResponse.json({ error: "File type not allowed" }, { status: 400 })
  }

  const parsed = requestSchema.safeParse({
    channelAccountId: formData.get("channelAccountId")?.toString(),
    platform: formData.get("platform")?.toString(),
  })
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid body", issues: parsed.error.flatten() },
      { status: 400 }
    )
  }

  const account = await prisma.channelAccount.findFirst({
    where: {
      workspaceId: auth.workspace.id,
      status: { in: ["connected", "active"] },
      ...(parsed.data.channelAccountId
        ? { id: parsed.data.channelAccountId }
        : parsed.data.platform
          ? { provider: PLATFORM_PROVIDER[parsed.data.platform] }
          : {}),
    },
    orderBy: { createdAt: "desc" },
  })

  if (!account) {
    return NextResponse.json({ error: "Zernio channel account not found" }, { status: 404 })
  }

  const uploaded = await uploadZernioMediaFile({
    account,
    file,
    fileName: file.name,
    contentType: file.type || undefined,
  })
  if (!uploaded) {
    return NextResponse.json({ error: "Selected account is not a Zernio inbox account" }, { status: 400 })
  }

  return NextResponse.json(uploaded)
})
