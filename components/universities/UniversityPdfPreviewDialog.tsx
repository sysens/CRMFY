"use client"

import { useEffect, useState } from "react"
import { Download, FileText, Loader2 } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import type { UniversityPdfPreviewTarget } from "./table-types"
import { fetchWithNetworkError } from "@/lib/client/error-handling"

interface UniversityPdfPreviewDialogProps {
  university: UniversityPdfPreviewTarget | null
  onOpenChange: (open: boolean) => void
}

function getBrochureRoute(universityId: string, disposition: "inline" | "attachment"): string {
  return `/api/universities/${universityId}/brochure?disposition=${disposition}`
}

export function UniversityPdfPreviewDialog({
  onOpenChange,
  university,
}: UniversityPdfPreviewDialogProps) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const isOpen = Boolean(university)
  const previewUniversityId = university?.brochurePdfUrl ? university.universityId : null

  // Sahifalarimizni iframe'ga qo'yish taqiqlangan (X-Frame-Options: DENY), shuning uchun PDF blob orqali ochiladi.
  useEffect(() => {
    if (!previewUniversityId) return

    const controller = new AbortController()
    let objectUrl: string | null = null

    const loadPreview = async () => {
      try {
        const response = await fetchWithNetworkError(getBrochureRoute(previewUniversityId, "inline"), {
          credentials: "include",
          signal: controller.signal,
        })
        if (!response.ok) {
          const body = (await response.json().catch(() => ({}))) as { error?: string }
          throw new Error(body.error || "PDF faylni ochib bo'lmadi")
        }
        const blob = await response.blob()
        if (controller.signal.aborted) return
        objectUrl = URL.createObjectURL(blob)
        setPreviewUrl(objectUrl)
      } catch (error) {
        if (controller.signal.aborted) return
        setPreviewError(error instanceof Error ? error.message : "PDF faylni ochib bo'lmadi")
      }
    }
    void loadPreview()

    return () => {
      controller.abort()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
      setPreviewUrl(null)
      setPreviewError(null)
    }
  }, [previewUniversityId])

  const downloadUrl = university ? getBrochureRoute(university.universityId, "attachment") : ""

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[88vh] max-h-[88vh] w-full max-w-[calc(100vw-2rem)] flex-col gap-0 overflow-hidden p-0 xl:max-w-[calc(100vw-200px)]">
        <DialogHeader className="border-b px-5 py-4">
          <div className="flex flex-col gap-3 pr-8 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 space-y-1">
              <DialogTitle className="flex items-center gap-2">
                <FileText className="h-5 w-5 text-primary" />
                Universitet PDF preview
              </DialogTitle>
              <DialogDescription className="truncate">
                {university?.universityName ?? "Universitet"} · {university?.brochurePdfFileName ?? "PDF fayl"}
              </DialogDescription>
            </div>
            {university?.brochurePdfUrl ? (
              <Button asChild variant="outline" size="sm" className="w-fit">
                <a href={downloadUrl} download>
                  <Download className="mr-2 h-4 w-4" />
                  Yuklab olish
                </a>
              </Button>
            ) : null}
          </div>
        </DialogHeader>

        {university?.brochurePdfUrl ? (
          previewUrl ? (
            <iframe
              src={previewUrl}
              title={`${university.universityName} PDF preview`}
              className="min-h-0 flex-1 bg-neutral-200 dark:bg-neutral-800"
            />
          ) : previewError ? (
            <div role="alert" className="flex min-h-0 flex-1 items-center justify-start p-8 text-sm text-red-600 dark:text-red-400">
              {previewError}
            </div>
          ) : (
            <div role="status" className="flex min-h-0 flex-1 items-center justify-center gap-2 p-8 text-sm text-neutral-500 dark:text-neutral-400">
              <Loader2 className="h-4 w-4 animate-spin" />
              PDF yuklanmoqda...
            </div>
          )
        ) : (
          <div className="flex min-h-0 flex-1 items-center justify-start p-8 text-sm text-neutral-500 dark:text-neutral-400">
            Bu universitet uchun PDF fayl biriktirilmagan.
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
