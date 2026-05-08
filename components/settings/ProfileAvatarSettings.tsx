'use client'

import { Loader2 } from 'lucide-react'
import type { ChangeEvent } from 'react'

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

interface ProfileAvatarSettingsProps {
  avatarUrl: string
  userEmail: string
  userName: string
  uploading: boolean
  onUpload: (event: ChangeEvent<HTMLInputElement>) => void
}

export function ProfileAvatarSettings({
  avatarUrl,
  userEmail,
  userName,
  uploading,
  onUpload,
}: ProfileAvatarSettingsProps) {
  return (
    <div className="flex items-center gap-4">
      <Avatar className="h-20 w-20 border">
        <AvatarImage src={avatarUrl} />
        <AvatarFallback className="bg-neutral-200 dark:bg-neutral-800 text-xl font-medium text-neutral-500 dark:text-neutral-400">
          {userName?.charAt(0) || userEmail?.charAt(0)}
        </AvatarFallback>
      </Avatar>
      <div className="space-y-2">
        <Label htmlFor="avatar-upload">Profil rasmi</Label>
        <div className="flex items-center gap-2">
          <Input
            id="avatar-upload"
            type="file"
            accept="image/jpeg,image/png,.jpg,.jpeg,.png"
            onChange={onUpload}
            className="h-8 max-w-md cursor-pointer text-xs"
            disabled={uploading}
          />
          {uploading ? <Loader2 className="h-4 w-4 animate-spin text-neutral-500 dark:text-neutral-400" /> : null}
        </div>
        <p className="text-[10px] text-neutral-500 dark:text-neutral-400">JPG yoki PNG. Maksimal 10MB.</p>
      </div>
    </div>
  )
}
