'use client'

import { useState } from 'react'
import { AlertTriangle, CheckCircle2, Copy, Loader2 } from 'lucide-react'
import { toast } from 'sonner'

import { useCreateUser } from './hooks/useCreateUser'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

interface UserCreateFormProps {
  smtpConfigured: boolean
  onSuccess: () => void
}

export function UserCreateForm({ smtpConfigured, onSuccess }: UserCreateFormProps) {
  const [newUserEmail, setNewUserEmail] = useState('')
  const [companyName, setCompanyName] = useState('')
  const [hasBranches, setHasBranches] = useState(false)

  const { createUser, isCreating, creationResult } = useCreateUser(onSuccess)

  const validateEmail = (email: string): boolean => {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
    return emailRegex.test(email)
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()

    if (!companyName.trim() || companyName.length < 2) {
      toast.error("Kompaniya nomi kamida 2 ta belgidan iborat bo'lishi kerak")
      return
    }

    if (!validateEmail(newUserEmail)) {
      toast.error("Noto'g'ri email formati")
      return
    }

    try {
      await createUser({
        email: newUserEmail,
        companyName,
        hasBranches,
      })

      setNewUserEmail('')
      setCompanyName('')
      setHasBranches(false)
    } catch {
      // hook already handles error feedback
    }
  }

  return (
    <Card className="border-border/70 bg-neutral-50/85 dark:bg-neutral-900/65">
      <CardHeader>
        <CardTitle>Yangi kompaniya qo&apos;shish</CardTitle>
        <CardDescription>
          Workspace yaratish, owner foydalanuvchini tayyorlash va kerak bo&apos;lsa filiallarni yoqish.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!smtpConfigured ? (
          <Alert>
            <AlertTriangle className="h-4 w-4" />
            <AlertTitle>Email sozlamalari aniqlanmadi</AlertTitle>
            <AlertDescription>
              Magic link yuborish uchun SMTP sozlamalarini `.env` faylida sozlang.
            </AlertDescription>
          </Alert>
        ) : null}

        <form onSubmit={handleSubmit} className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_180px_auto]">
          <div className="space-y-2">
            <Label htmlFor="admin-company-name">Kompaniya nomi</Label>
            <Input
              id="admin-company-name"
              type="text"
              placeholder="Kompaniya nomi"
              value={companyName}
              onChange={(event) => setCompanyName(event.target.value)}
              required
              minLength={2}
              maxLength={100}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="admin-company-email">Email</Label>
            <Input
              id="admin-company-email"
              type="email"
              placeholder="email@example.com"
              value={newUserEmail}
              onChange={(event) => setNewUserEmail(event.target.value)}
              required
            />
          </div>
          <div className="flex items-end">
            <div className="flex h-10 w-full items-center gap-3 rounded-xl border border-border/70 bg-neutral-200/20 dark:bg-neutral-800/20 px-3">
              <Checkbox
                id="admin-company-has-branches"
                checked={hasBranches}
                onCheckedChange={(checked) => setHasBranches(checked === true)}
              />
              <Label
                htmlFor="admin-company-has-branches"
                className="cursor-pointer text-sm font-medium"
              >
                Filiallar bor
              </Label>
            </div>
          </div>
          <div className="flex items-end">
            <Button type="submit" disabled={isCreating} className="w-full xl:w-auto">
              {isCreating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Yaratish
            </Button>
          </div>
        </form>

        {creationResult?.success ? (
          <Alert className="border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-300" />
            <AlertTitle>Kompaniya muvaffaqiyatli yaratildi</AlertTitle>
            <AlertDescription className="space-y-3">
              {creationResult.warning ? (
                <p className="text-amber-600 dark:text-amber-300">{creationResult.warning}</p>
              ) : null}
              {creationResult.magicLink ? (
                <div className="space-y-2">
                  <p className="text-xs font-medium uppercase tracking-wide text-emerald-700/80 dark:text-emerald-300/80">
                    Magic link
                  </p>
                  <div className="flex gap-2">
                    <Input readOnly value={creationResult.magicLink} className="font-mono text-xs" />
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      onClick={() => {
                        void navigator.clipboard.writeText(creationResult.magicLink || '')
                        toast.success('Havola nusxalandi')
                      }}
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              ) : null}
            </AlertDescription>
          </Alert>
        ) : null}
      </CardContent>
    </Card>
  )
}
