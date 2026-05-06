'use client'

import { ImageIcon, Loader2, Trash2 } from 'lucide-react'
import type { ChangeEvent } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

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
    <div className="grid gap-4 rounded-xl border border-border/70 bg-muted/20 p-4 md:grid-cols-[180px_minmax(0,1fr)]">
      <div className="relative h-28 overflow-hidden rounded-lg border border-border/70 bg-background">
        {backgroundImageUrl ? (
          <div
            className="absolute inset-0 bg-cover bg-center"
            style={{ backgroundImage: `url(${JSON.stringify(backgroundImageUrl)})` }}
          />
        ) : (
          <div className="flex h-full items-center justify-center text-muted-foreground">
            <ImageIcon className="h-7 w-7" />
          </div>
        )}
        <div className="absolute inset-0 bg-background/15" />
      </div>

      <div className="min-w-0 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label htmlFor="dashboard-background-upload">Dashboard background rasmi</Label>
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
          {uploading ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /> : null}
        </div>
        <p className="text-[10px] text-muted-foreground">
          JPG yoki PNG yuklang. Saqlangandan keyin login&apos;dan keyingi sahifalarda ShapeGrid o&apos;rniga shu rasm chiqadi.
        </p>
      </div>
    </div>
  )
}
