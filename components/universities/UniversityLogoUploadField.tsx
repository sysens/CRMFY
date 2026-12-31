'use client'

import Image from 'next/image'
import { useRef, useState, type ChangeEvent } from 'react'
import { Image as ImageIcon, Loader2, Trash2, Upload } from 'lucide-react'
import { toast } from 'sonner'

import { api } from '@/lib/client/api'
import { getUploadFileError } from '@/lib/shared/upload-policy'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'

interface UniversityLogoUploadFieldProps {
  id: string
  value: string
  disabled?: boolean
  onChange: (value: string) => void
}

export function UniversityLogoUploadField({
  id,
  value,
  disabled,
  onChange,
}: UniversityLogoUploadFieldProps) {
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

    const fileError = /\.(jpe?g|png)$/i.test(file.name)
      ? getUploadFileError(file)
      : 'Faqat JPG yoki PNG rasm yuklash mumkin'
    if (fileError) {
      toast.error(fileError)
      event.target.value = ''
      return
    }

    try {
      setUploading(true)
      const { url } = await api.upload.file(file)
      onChange(url)
      toast.success('Universitet logosi yuklandi')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Logo yuklashda xatolik')
    } finally {
      setUploading(false)
      event.target.value = ''
    }
  }

  return (
    <div className="space-y-2 md:col-span-2">
      <Label htmlFor={id}>Universitet logosi</Label>
      <input
        ref={inputRef}
        id={id}
        type="file"
        accept="image/jpeg,image/png"
        className="hidden"
        disabled={disabled || uploading}
        onChange={(event) => void handleFileChange(event)}
      />

      <div className="flex min-h-20 flex-col gap-3 rounded-lg border border-dashed border-border/70 bg-neutral-200/20 dark:bg-neutral-800/20 p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex items-center gap-3">
          {value ? (
            <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-md border border-border/70 bg-neutral-50 dark:bg-neutral-950">
              <Image
                src={value}
                alt="Universitet logosi"
                fill
                sizes="56px"
                className="object-cover"
                loading="lazy"
                unoptimized
              />
            </div>
          ) : (
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-md border border-dashed border-border/70 bg-neutral-50 dark:bg-neutral-950 text-neutral-500 dark:text-neutral-400">
              <ImageIcon className="h-5 w-5" />
            </div>
          )}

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
            {value ? 'Almashtirish' : 'Yuklash'}
          </Button>
          {value ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-neutral-500 dark:text-neutral-400"
              disabled={disabled || uploading}
              aria-label="Logoni olib tashlash"
              onClick={() => onChange('')}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  )
}
