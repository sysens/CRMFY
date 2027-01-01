'use client'

import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

interface ProfileAccountFieldsProps {
  currentPassword: string
  setCurrentPassword: (value: string) => void
  currentPasswordRequired: boolean
  password: string
  phone: string
  roleLabel: string
  setPassword: (value: string) => void
  setPhone: (value: string) => void
  setUserEmail: (value: string) => void
  setUserName: (value: string) => void
  setTelegramChatId: (value: string) => void
  telegramChatId: string
  userEmail: string
  userName: string
}

export function ProfileAccountFields({
  currentPassword,
  setCurrentPassword,
  currentPasswordRequired,
  password,
  phone,
  roleLabel,
  setPassword,
  setPhone,
  setUserEmail,
  setUserName,
  setTelegramChatId,
  telegramChatId,
  userEmail,
  userName,
}: ProfileAccountFieldsProps) {
  return (
    <>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="user-name">To'liq ism</Label>
          <Input id="user-name" value={userName} onChange={(event) => setUserName(event.target.value)} placeholder="Ism sharif" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="user-email">Email manzili</Label>
          <Input id="user-email" type="email" value={userEmail} onChange={(event) => setUserEmail(event.target.value)} placeholder="pochta@manzil.uz" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="user-role">Sizning rolingiz</Label>
          <Input id="user-role" value={roleLabel} disabled />
        </div>
        <div className="space-y-2">
          <Label htmlFor="user-telegram-chat-id">Telegram chat ID</Label>
          <Input
            id="user-telegram-chat-id"
            inputMode="numeric"
            value={telegramChatId}
            onChange={(event) => setTelegramChatId(event.target.value)}
            placeholder="123456789"
            aria-describedby="user-telegram-chat-id-hint"
          />
          <p id="user-telegram-chat-id-hint" className="text-xs text-neutral-500 dark:text-neutral-400">
            Robot xabarlari shu Telegram hisobingizga keladi. Avval kompaniyaning xabarnoma botiga /start yuboring.
          </p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="user-phone">Telefon raqami</Label>
          <Input
            id="user-phone"
            type="tel"
            autoComplete="tel"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            placeholder="+998 90 123 45 67"
            aria-describedby="user-phone-hint"
          />
          <p id="user-phone-hint" className="text-xs text-neutral-500 dark:text-neutral-400">
            Robotning xodimga yuboradigan SMS xabarlari shu raqamga keladi.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="password">Yangi parol</Label>
          <Input
            id="password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Joriy parolni qoldirish uchun bo'sh qoldiring"
          />
        </div>
        {currentPasswordRequired ? (
          <div className="space-y-2">
            <Label htmlFor="current-password">Joriy parol</Label>
            <Input
              id="current-password"
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              placeholder="Parol yoki emailni o'zgartirish uchun"
            />
          </div>
        ) : null}
      </div>
    </>
  )
}
