'use client'

import { Lock, Mail, User as UserIcon } from 'lucide-react'

import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

interface ProfileAccountFieldsProps {
  currentPassword: string
  setCurrentPassword: (value: string) => void
  password: string
  roleLabel: string
  setPassword: (value: string) => void
  setUserEmail: (value: string) => void
  setUserName: (value: string) => void
  userEmail: string
  userName: string
}

export function ProfileAccountFields({
  currentPassword,
  setCurrentPassword,
  password,
  roleLabel,
  setPassword,
  setUserEmail,
  setUserName,
  userEmail,
  userName,
}: ProfileAccountFieldsProps) {
  return (
    <>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="user-name">To'liq ism</Label>
          <div className="relative">
            <UserIcon className="absolute left-3 top-2.5 h-4 w-4 text-neutral-500 dark:text-neutral-400" />
            <Input id="user-name" value={userName} onChange={(event) => setUserName(event.target.value)} placeholder="Ism sharif" className="pl-9" />
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="user-email">Email manzili</Label>
          <div className="relative">
            <Mail className="absolute left-3 top-2.5 h-4 w-4 text-neutral-500 dark:text-neutral-400" />
            <Input id="user-email" type="email" value={userEmail} onChange={(event) => setUserEmail(event.target.value)} placeholder="pochta@manzil.uz" className="pl-9" />
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="user-role">Sizning rolingiz</Label>
          <Input id="user-role" value={roleLabel} disabled className="max-w-md bg-neutral-200 dark:bg-neutral-800" />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="password">Yangi parol</Label>
          <div className="relative">
            <Lock className="absolute left-3 top-2.5 h-4 w-4 text-neutral-500 dark:text-neutral-400" />
            <Input
              id="password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Joriy parolni qoldirish uchun bo'sh qoldiring"
              className="pl-9"
            />
          </div>
        </div>
        {password ? (
          <div className="space-y-2">
            <Label htmlFor="current-password">Joriy parol</Label>
            <div className="relative">
              <Lock className="absolute left-3 top-2.5 h-4 w-4 text-neutral-500 dark:text-neutral-400" />
              <Input
                id="current-password"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
                placeholder="Parolni o'zgartirish uchun joriy parol"
                className="pl-9"
              />
            </div>
          </div>
        ) : null}
      </div>
    </>
  )
}
