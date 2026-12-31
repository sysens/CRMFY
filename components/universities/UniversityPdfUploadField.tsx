"use client"

import { useRef, useState, type ChangeEvent } from "react"
import { FileText, Loader2, Trash2, Upload } from "lucide-react"
import { toast } from "sonner"

import { api } from "@/lib/client/api"
import { getUploadFileError } from "@/lib/shared/upload-policy"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import type { UniversityPdfValue } from "./types"

interface UniversityPdfUploadFieldProps {
  id: string
  value: UniversityPdfValue | null
  disabled?: boolean
  onChange: (value: UniversityPdfValue | null) => void
}

function formatFileSize(sizeBytes: number): string {
  if (sizeBytes >= 1024 * 1024) {
    return `${(sizeBytes / (1024 * 1024)).toFixed(1)} MB`
  }

  if (sizeBytes >= 1024) {
    return `${Math.ceil(sizeBytes / 1024)} KB`
  }

  return `${sizeBytes} B`
}

function isPdfFile(file: File): boolean {
  return file.type === "application/pdf" || file.name.toLocaleLowerCase().endsWith(".pdf")
}

export function UniversityPdfUploadField({
  disabled,
  id,
  onChange,
  value,
}: UniversityPdfUploadFieldProps) {
  const inputRef = useRef<HTMLInputElement | null>(null)
  const [uploading, setUploading] = useState(false)

  const openPicker = () => {
    if (disabled || uploading) {
      return
    }
    inputRef.current?.click()
  }

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) {
      return
    }

    const fileError = isPdfFile(file) ? getUploadFileError(file) : "Faqat PDF fayl yuklash mumkin"
    if (fileError) {
      toast.error(fileError)
      event.target.value = ""
      return
    }

    try {
      setUploading(true)
      const { url } = await api.upload.file(file)
      onChange({
        url,
        fileName: file.name,
        sizeBytes: file.size,
      })
      toast.success("Universitet PDF fayli yuklandi")
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "PDF yuklashda xatolik yuz berdi")
    } finally {
      setUploading(false)
      event.target.value = ""
    }
  }

  return (
    <div className="space-y-2 md:col-span-2">
      <Label htmlFor={id}>Universitet PDF fayli</Label>
      <input
        ref={inputRef}
        id={id}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        disabled={disabled || uploading}
        onChange={(event) => void handleFileChange(event)}
      />

      <div className="flex min-h-20 flex-col gap-3 rounded-lg border border-dashed border-border/70 bg-neutral-200/20 dark:bg-neutral-800/20 p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex items-center gap-3">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-md border border-dashed border-border/70 bg-neutral-50 dark:bg-neutral-950 text-neutral-500 dark:text-neutral-400">
            <FileText className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">
              {value?.fileName || "PDF fayl biriktirilmagan"}
            </p>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              {value ? `${formatFileSize(value.sizeBytes)} · ko'rish va yuklab olish uchun ishlatiladi` : "Prospekt, shartnoma yoki universitet ma'lumotnomasi"}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 px-3"
            disabled={disabled || uploading}
            onClick={openPicker}
          >
            {uploading ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Upload className="mr-2 h-4 w-4" />
            )}
            {value ? "Almashtirish" : "Yuklash"}
          </Button>
          {value ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-neutral-500 dark:text-neutral-400"
              disabled={disabled || uploading}
              onClick={() => onChange(null)}
              aria-label="PDF faylni olib tashlash"
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  )
}
