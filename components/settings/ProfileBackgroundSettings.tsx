'use client'

import { ImageIcon, Loader2, Trash2 } from 'lucide-react'
import type { ChangeEvent } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { siteFileUrl } from '@/lib/client/file-url'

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
    <div className="grid gap-4 rounded-xl border border-border/70 bg-neutral-200/20 dark:bg-neutral-800/20 p-4 md:grid-cols-[180px_minmax(0,1fr)]">
      <div className="relative h-28 overflow-hidden rounded-lg border border-border/70 bg-neutral-50 dark:bg-neutral-950">
        {backgroundImageUrl ? (
          <div
            className="absolute inset-0 bg-cover bg-center"
            style={{ backgroundImage: `url(${JSON.stringify(siteFileUrl(backgroundImageUrl))})` }}
          />
        ) : (
          <div className="flex h-full items-center justify-center text-neutral-500 dark:text-neutral-400">
            <ImageIcon className="h-7 w-7" />
          </div>
        )}
        {backgroundImageUrl ? (
          <div className="absolute inset-0 bg-neutral-50/10 dark:bg-neutral-950/15" />
        ) : null}
      </div>

      <div className="min-w-0 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label htmlFor="dashboard-background-upload">Ish maydoni foni</Label>
          {backgroundImageUrl ? (
            <Button type="button" variant="outline" size="sm" onClick={onRemove} disabled={uploading}>
              <Trash2 className="h-4 w-4" />
              Olib tashlash
            </Button>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          <Input
            id="dashboard-background-upload"
            type="file"
            accept="image/jpeg,image/png,.jpg,.jpeg,.png"
            onChange={onUpload}
            className="h-8 max-w-md cursor-pointer text-xs"
            disabled={uploading}
          />
          {uploading ? <Loader2 className="h-4 w-4 animate-spin text-neutral-500 dark:text-neutral-400" /> : null}
        </div>
        <p className="text-[10px] text-neutral-500 dark:text-neutral-400">
          JPG yoki PNG yuklang. Saqlangandan keyin tizim sahifalarining foni shu rasm bo&apos;ladi.
        </p>
      </div>
    </div>
  )
}
