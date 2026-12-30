"use client"

import { useEffect } from "react"
import Image from "next/image"
import { CircleAlertIcon, FileIcon, ImagePlus, Loader2, XIcon } from "lucide-react"

import {
  formatBytes,
  useFileUpload,
  type FileMetadata,
  type FileWithPreview,
} from "@/hooks/use-file-upload"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

interface DashboardGalleryUploadProps {
  accept: string
  className?: string
  disabled?: boolean
  maxFiles: number
  maxSize: number
  onFilesAdded: (files: FileWithPreview[]) => void
  resetToken: number
  uploading: boolean
}

function isImageFile(file: File | FileMetadata): boolean {
  return file.type.startsWith("image/")
}

export function DashboardGalleryUpload({
  accept,
  className,
  disabled = false,
  maxFiles,
  maxSize,
  onFilesAdded,
  resetToken,
  uploading,
}: DashboardGalleryUploadProps) {
  const [
    { files, isDragging, errors },
    {
      removeFile,
      handleDragEnter,
      handleDragLeave,
      handleDragOver,
      handleDrop,
      openFileDialog,
      getInputProps,
      clearFiles,
    },
  ] = useFileUpload({
    accept,
    maxFiles,
    maxSize,
    multiple: true,
    onFilesAdded,
  })

  useEffect(() => {
    if (resetToken > 0) {
      clearFiles()
    }
  }, [clearFiles, resetToken])

  return (
    <div className={cn("w-full space-y-3", className)}>
      <div
        className={cn(
          "flex min-h-20 items-center gap-3 rounded-lg border border-dashed p-4 transition-colors",
          isDragging
            ? "border-primary bg-primary/5"
            : "border-muted-foreground/25 bg-neutral-50/70 dark:bg-neutral-950/70 hover:border-neutral-500/50",
          disabled && "pointer-events-none opacity-70"
        )}
        onDragEnter={handleDragEnter}
        onDragLeave={handleDragLeave}
        onDragOver={handleDragOver}
        onDrop={handleDrop}
      >
        <input {...getInputProps({ disabled })} className="sr-only" />

        <Button
          type="button"
          onClick={openFileDialog}
          size="sm"
          disabled={disabled}
          className={cn("font-bold", isDragging && "animate-bounce")}
        >
          {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
          Rasm yuklash
        </Button>

        <div className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto">
          {files.length === 0 ? (
            <p className="truncate text-sm text-neutral-500 dark:text-neutral-400">JPG yoki PNG, har biri {formatBytes(maxSize)} gacha</p>
          ) : (
            files.map((fileItem) => (
              <div key={fileItem.id} className="group/item relative shrink-0">
                {isImageFile(fileItem.file) && fileItem.preview ? (
                  <Image
                    src={fileItem.preview}
                    alt={fileItem.file.name}
                    width={48}
                    height={48}
                    unoptimized
                    className="h-12 w-12 rounded-lg border object-cover"
                    title={`${fileItem.file.name} (${formatBytes(fileItem.file.size)})`}
                  />
                ) : (
                  <div
                    className="flex h-12 w-12 items-center justify-center rounded-lg border bg-neutral-200 dark:bg-neutral-800"
                    title={`${fileItem.file.name} (${formatBytes(fileItem.file.size)})`}
                  >
                    <FileIcon className="h-5 w-5 text-neutral-500 dark:text-neutral-400" />
                  </div>
                )}

                <Button
                  type="button"
                  onClick={() => removeFile(fileItem.id)}
                  variant="outline"
                  size="icon"
                  disabled={disabled}
                  className="absolute -right-2 -top-2 size-5 rounded-full opacity-0 shadow-md transition-opacity group-hover/item:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
                  aria-label={`${fileItem.file.name} faylini olib tashlash`}
                >
                  <XIcon className="size-3" />
                </Button>
              </div>
            ))
          )}
        </div>

        {files.length > 0 ? (
          <div className="shrink-0 text-xs text-neutral-500 dark:text-neutral-400">
            {files.length}/{maxFiles}
          </div>
        ) : null}
      </div>

      {errors.length > 0 ? (
        <Alert variant="destructive">
          <CircleAlertIcon className="h-4 w-4" />
          <AlertTitle>Yuklash xatosi</AlertTitle>
          <AlertDescription>
            {errors.map((error) => (
              <p key={error} className="last:mb-0">
                {error}
              </p>
            ))}
          </AlertDescription>
        </Alert>
      ) : null}
    </div>
  )
}
