'use client'

import { useState } from 'react'
import { FileText, Loader2, Upload, X, XCircle } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'
import { formatBytes, useFileUpload, type FileWithPreview } from '@/hooks/use-file-upload'
import { RandevuPdfUploadResult } from './RandevuPdfUploadResult'
import type { ExtractedData, RandevuCheckResult } from './randevu-upload-types'

export type { ExtractedData } from './randevu-upload-types'

interface RandevuApiResponse {
  data?: ExtractedData
  details?: string[]
  error?: string
  errors?: string[]
  success?: boolean
}

interface RandevuPdfUploadProps {
  variant?: 'full' | 'compact'
  onDataExtracted?: (data: ExtractedData) => void
  onSuccess?: (result: RandevuCheckResult) => void
}

const MAX_PDF_SIZE = 10 * 1024 * 1024

function getUploadedFile(fileItem: FileWithPreview | undefined): File | null {
  if (!fileItem || !(fileItem.file instanceof File)) return null
  return fileItem.file
}

export function RandevuPdfUpload({
  variant = 'full',
  onDataExtracted,
  onSuccess,
}: RandevuPdfUploadProps) {
  const [file, setFile] = useState<File | null>(null)
  const [uploading, setUploading] = useState(false)
  const [result, setResult] = useState<RandevuCheckResult | null>(null)
  const [error, setError] = useState('')
  const isCompact = variant === 'compact'

  const [
    { files, isDragging, errors },
    {
      clearFiles,
      getInputProps,
      handleDragEnter,
      handleDragLeave,
      handleDragOver,
      handleDrop,
      openFileDialog,
      removeFile,
    },
  ] = useFileUpload({
    accept: '.pdf,application/pdf',
    maxFiles: 1,
    maxSize: MAX_PDF_SIZE,
    multiple: false,
    onFilesAdded: (addedFiles) => {
      const uploadedFile = getUploadedFile(addedFiles[0])
      if (!uploadedFile) return
      setFile(uploadedFile)
      setResult(null)
      setError('')
    },
  })

  const handleUpload = async () => {
    if (!file) return

    setUploading(true)
    setError('')
    setResult(null)

    try {
      const formData = new FormData()
      formData.append('file', file)

      const response = await fetchWithCsrf('/api/randevu/parse-pdf', {
        method: 'POST',
        body: formData,
      })
      const data = (await response.json().catch(() => ({}))) as RandevuApiResponse

      if (!response.ok || !data.data) {
        throw new Error(data.error || data.details?.join(', ') || 'Xatolik yuz berdi')
      }

      const mappedResult: RandevuCheckResult = {
        success: Boolean(data.success),
        extractedData: data.data,
        checkType: data.data.phone ? 'phone' : 'email',
        error: data.errors?.join(', '),
      }

      setResult(mappedResult)

      if (mappedResult.success) {
        onDataExtracted?.(mappedResult.extractedData)
        onSuccess?.(mappedResult)
      }
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : 'Xatolik yuz berdi')
    } finally {
      setUploading(false)
    }
  }

  const handleReset = () => {
    clearFiles()
    setFile(null)
    setResult(null)
    setError('')
  }

  const handleRemoveFile = (id: string) => {
    removeFile(id)
    setFile(null)
    setResult(null)
    setError('')
  }

  const textSize = isCompact ? 'text-xs' : 'text-sm'
  const iconSize = isCompact ? 14 : 16

  return (
    <div className={cn(isCompact ? 'space-y-3' : 'space-y-4 rounded-2xl border border-border/70 bg-neutral-50/70 dark:bg-neutral-900/60 p-4 backdrop-blur')}>
      <div className="flex items-center justify-between">
        <label className={cn('block font-medium text-neutral-950 dark:text-neutral-50', textSize)}>
          {isCompact ? 'Randevu yuklash' : 'Randevu faylini yuklash'}
        </label>
        {(result || file) ? (
          <button
            type="button"
            onClick={handleReset}
            className={cn('text-neutral-500 dark:text-neutral-400 transition-colors hover:text-neutral-950 dark:hover:text-neutral-50', textSize)}
            aria-label="Randevu faylini tozalash"
          >
            <X size={iconSize} />
          </button>
        ) : null}
      </div>

      {!result ? (
        <div className="space-y-3">
          <div
            className={cn(
              'flex min-h-20 items-center gap-3 rounded-lg border border-dashed p-4 transition-colors',
              isDragging
                ? 'border-orange-500 bg-orange-500/5'
                : 'border-muted-foreground/25 bg-neutral-50/70 dark:bg-neutral-950/70 hover:border-neutral-500/50',
              uploading && 'pointer-events-none opacity-70'
            )}
            onDragEnter={handleDragEnter}
            onDragLeave={handleDragLeave}
            onDragOver={handleDragOver}
            onDrop={handleDrop}
          >
            <input {...getInputProps({ disabled: uploading })} className="sr-only" />
            <Button
              type="button"
              onClick={openFileDialog}
              size={isCompact ? 'sm' : 'default'}
              disabled={uploading}
              className={cn('font-bold', isDragging && 'animate-bounce')}
            >
              {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
              Randevu yuklash
            </Button>

            <div className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto">
              {files.length === 0 ? (
                <p className="truncate text-sm text-neutral-500 dark:text-neutral-400">
                  PDF fayl, {formatBytes(MAX_PDF_SIZE)} gacha
                </p>
              ) : (
                files.map((fileItem) => (
                  <div key={fileItem.id} className="group/item relative shrink-0">
                    <div
                      className="flex h-12 min-w-36 items-center gap-2 rounded-lg border bg-neutral-200 dark:bg-neutral-800 px-3"
                      title={`${fileItem.file.name} (${formatBytes(fileItem.file.size)})`}
                    >
                      <FileText className="h-5 w-5 text-neutral-500 dark:text-neutral-400" />
                      <div className="min-w-0">
                        <p className="max-w-24 truncate text-xs font-semibold text-neutral-950 dark:text-neutral-50">{fileItem.file.name}</p>
                        <p className="text-[10px] text-neutral-500 dark:text-neutral-400">{formatBytes(fileItem.file.size)}</p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      onClick={() => handleRemoveFile(fileItem.id)}
                      variant="outline"
                      size="icon"
                      disabled={uploading}
                      className="absolute -right-2 -top-2 size-5 rounded-full opacity-0 shadow-md transition-opacity group-hover/item:opacity-100"
                      aria-label={`${fileItem.file.name} faylini olib tashlash`}
                    >
                      <X className="size-3" />
                    </Button>
                  </div>
                ))
              )}
            </div>
          </div>

          {[...errors, error].filter(Boolean).map((message) => (
            <div key={message} className="flex items-start gap-2 rounded-lg border border-destructive/20 bg-destructive/10 p-2">
              <XCircle size={iconSize} className="mt-0.5 shrink-0 text-destructive" />
              <p className={cn('text-destructive', isCompact ? 'text-[10px]' : textSize)}>{message}</p>
            </div>
          ))}

          {file ? (
            <Button
              type="button"
              onClick={handleUpload}
              disabled={uploading}
              size={isCompact ? 'sm' : 'default'}
              className={cn('w-full', textSize)}
            >
              {uploading ? (
                <>
                  <Loader2 size={iconSize} className="mr-1 animate-spin" />
                  Tekshirilmoqda...
                </>
              ) : (
                <>
                  <Upload size={iconSize} className="mr-1" />
                  Tekshirish
                </>
              )}
            </Button>
          ) : null}
        </div>
      ) : (
        <RandevuPdfUploadResult result={result} isCompact={isCompact} iconSize={iconSize} textSize={textSize} />
      )}
    </div>
  )
}
