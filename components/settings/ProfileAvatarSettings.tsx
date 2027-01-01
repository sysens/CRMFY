'use client'

import { Camera, Loader2 } from 'lucide-react'
import type { ChangeEvent } from 'react'

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'

interface ProfileAvatarSettingsProps {
  avatarUrl: string
  uploading: boolean
  onUpload: (event: ChangeEvent<HTMLInputElement>) => void
}

export function ProfileAvatarSettings({
  avatarUrl,
  uploading,
  onUpload,
}: ProfileAvatarSettingsProps) {
  return (
    <div className="flex flex-col items-center gap-2">
      <label className="group relative cursor-pointer rounded-full has-focus-visible:ring-2 has-focus-visible:ring-ring has-focus-visible:ring-offset-2 has-disabled:cursor-default">
        <input
          id="avatar-upload"
          type="file"
          accept="image/jpeg,image/png,.jpg,.jpeg,.png"
          onChange={onUpload}
          className="sr-only"
          aria-label="Profil rasmi"
          aria-describedby="avatar-upload-hint"
          disabled={uploading}
        />
        <Avatar className="size-28">
          <AvatarImage src={avatarUrl} alt="" className="object-cover" />
          <AvatarFallback className="bg-primary" />
        </Avatar>
        <span className="absolute inset-0 grid place-items-center rounded-full bg-black/35 text-white transition-colors group-hover:bg-black/50">
          {uploading ? <Loader2 className="size-9 animate-spin" /> : <Camera className="size-9" strokeWidth={1.75} />}
        </span>
      </label>
      <p id="avatar-upload-hint" className="text-sm text-neutral-500 dark:text-neutral-400">JPG yoki PNG, ko&apos;pi bilan 10 MB</p>
    </div>
  )
}
