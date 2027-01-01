'use client'

import { ImageIcon, Loader2, Trash2 } from 'lucide-react'
import type { ChangeEvent } from 'react'

import { Button, buttonVariants } from '@/components/ui/button'
import { siteFileUrl } from '@/lib/client/file-url'
import { cn } from '@/lib/utils'

interface ProfileBackgroundSettingsProps {
  backgroundImageUrl: string
  uploading: boolean
  onRemove: () => void
  onUpload: (event: ChangeEvent<HTMLInputElement>) => void
}

export function ProfileBackgroundSettings({
  backgroundImageUrl,
  uploading,
  onRemove,
  onUpload,
}: ProfileBackgroundSettingsProps) {
  return (
    <div className="flex flex-wrap items-center gap-4">
      <div className="grid h-24 w-40 shrink-0 place-items-center overflow-hidden rounded-xl bg-neutral-200 text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400">
        {backgroundImageUrl ? (
          <div
            className="size-full bg-cover bg-center"
            style={{ backgroundImage: `url(${JSON.stringify(siteFileUrl(backgroundImageUrl))})` }}
          />
        ) : (
          <ImageIcon className="size-8" />
        )}
      </div>

      <div className="min-w-56 flex-1 space-y-2">
        <div>
          <p className="font-medium">Ish maydoni foni</p>
          <p id="dashboard-background-hint" className="text-sm text-neutral-500 dark:text-neutral-400">
            Tizim sahifalarining foni shu rasm bo&apos;ladi. JPG yoki PNG.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <label
            data-slot="button"
            data-size="default"
            className={cn(
              buttonVariants({ variant: 'outline' }),
              'cursor-pointer has-focus-visible:ring-2 has-focus-visible:ring-ring/50 has-disabled:cursor-default has-disabled:opacity-50'
            )}
          >
            <input
              id="dashboard-background-upload"
              type="file"
              accept="image/jpeg,image/png,.jpg,.jpeg,.png"
              onChange={onUpload}
              className="sr-only"
              aria-label="Ish maydoni foni"
              aria-describedby="dashboard-background-hint"
              disabled={uploading}
            />
            {uploading ? <Loader2 className="animate-spin" /> : <ImageIcon />}
            Rasm tanlash
          </label>
          {backgroundImageUrl ? (
            <Button type="button" variant="ghost" onClick={onRemove} disabled={uploading}>
              <Trash2 />
              Olib tashlash
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  )
}
