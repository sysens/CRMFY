'use client'

import { useRef, useState, type ChangeEvent } from 'react'
import { Image as ImageIcon, Loader2, Trash2, Upload } from 'lucide-react'
import { toast } from 'sonner'

import { api } from '@/lib/client/api'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'

interface UniversityLogoUploadFieldProps {
  id: string
  value: string
  disabled?: boolean
  onChange: (value: string) => void
}

function getLogoFileLabel(url: string) {
  const lastSegment = url.split('/').pop()
  return lastSegment && lastSegment.trim() ? decodeURIComponent(lastSegment) : 'logo'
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

    try {
      setUploading(true)
      const { url } = await api.upload.file(file, 'university')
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
        accept="image/*"
        className="hidden"
        disabled={disabled || uploading}
        onChange={(event) => void handleFileChange(event)}
      />

      <div className="flex min-h-16 flex-col gap-3 rounded-lg border border-dashed border-border/70 bg-muted/20 p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-sm font-medium text-foreground">
            <ImageIcon className="h-4 w-4 text-muted-foreground" />
            {value ? getLogoFileLabel(value) : 'Logo yuklanmagan'}
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            PNG, JPG yoki WEBP. URL qo&apos;lda kiritilmaydi, fayl yuklanadi.
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {value ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 px-3"
              onClick={() => window.open(value, '_blank', 'noopener,noreferrer')}
            >
              Ko&apos;rish
            </Button>
          ) : null}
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
              className="h-8 w-8 text-muted-foreground"
              disabled={disabled || uploading}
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
