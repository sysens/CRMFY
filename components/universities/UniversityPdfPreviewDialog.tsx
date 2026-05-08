"use client"

import { Download, FileText } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import type { UniversityPdfPreviewTarget } from "./table-types"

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
  const isOpen = Boolean(university)
  const previewUrl = university ? getBrochureRoute(university.universityId, "inline") : ""
  const downloadUrl = university ? getBrochureRoute(university.universityId, "attachment") : ""

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[88vh] max-h-[88vh] w-full max-w-[calc(100vw-2rem)] flex-col gap-0 overflow-hidden p-0 xl:max-w-[calc(100vw-200px)]">
        <DialogHeader className="border-b px-5 py-4">
          <div className="flex flex-col gap-3 pr-8 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 space-y-1">
              <DialogTitle className="flex items-center gap-2">
                <FileText className="h-5 w-5 text-orange-500" />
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
          <iframe
            src={previewUrl}
            title={`${university.universityName} PDF preview`}
            className="min-h-0 flex-1 bg-neutral-200 dark:bg-neutral-800"
          />
        ) : (
          <div className="flex min-h-0 flex-1 items-center justify-start p-8 text-sm text-neutral-500 dark:text-neutral-400">
            Bu universitet uchun PDF fayl biriktirilmagan.
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
