'use client'

import { useEffect, useState } from 'react'
import { Loader2, Save, User as UserIcon, Building2, Lock, Mail } from 'lucide-react'
import { toast } from 'sonner'

import { api } from '@/lib/client/api'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Skeleton } from '@/components/ui/skeleton'

interface GeneralSettingsProps {
  userRole: string | null
  canEditSettings: boolean
}

const GeneralSettings = ({ userRole, canEditSettings }: GeneralSettingsProps) => {
  const [workspaceName, setWorkspaceName] = useState('')
  const [userName, setUserName] = useState('')
  const [userEmail, setUserEmail] = useState('')
  const [password, setPassword] = useState('')
  const [avatarUrl, setAvatarUrl] = useState('')
  const [uploading, setUploading] = useState(false)
  
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const normalizedUserRole = userRole?.trim().toLowerCase() || ''
  const roleLabel =
    normalizedUserRole === 'admin'
      ? 'Admin'
      : (userRole && normalizedUserRole !== 'custom'
          ? userRole
          : 'Rol biriktirilmagan')

  useEffect(() => {
    void loadData()
  }, [])

  const loadData = async () => {
    try {
      const [workspaceRes, meRes] = await Promise.all([
        fetch('/api/settings/workspace', { cache: 'no-store', credentials: 'include' }),
        fetch('/api/me', { cache: 'no-store', credentials: 'include' })
      ])
      
      const workspaceData = await workspaceRes.json()
      const meData = await meRes.json()

      if (!workspaceRes.ok) throw new Error(workspaceData.error || 'Failed to load workspace')
      if (!meRes.ok) throw new Error(meData.error || 'Failed to load profile')

      setWorkspaceName(workspaceData.workspace.name)
      setUserName(meData.user.name || '')
      setUserEmail(meData.user.email || '')
      setAvatarUrl(meData.user.avatarUrl || '')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Xatolik yuz berdi')
    } finally {
      setLoading(false)
    }
  }

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    setUploading(true)
    setError(null)

    try {
      const { url } = await api.upload.file(file)
      setAvatarUrl(url)
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Xatolik yuz berdi'
      setError(msg)
      toast.error(msg)
    } finally {
      setUploading(false)
    }
  }

  const handleSaveProfile = async () => {
    setSaving(true)
    setError(null)
    try {
      const profilePayload = {
        name: userName.trim(),
        email: userEmail.trim(),
        password: password || undefined,
        avatarUrl: avatarUrl.trim() || null,
      }

      const profileData = await api.request<{
        user?: { id: string; email: string; name: string | null; avatarUrl: string | null }
        emailVerificationSent?: boolean
      }>('/api/me', {
        method: 'PATCH',
        body: JSON.stringify(profilePayload),
      })

      if (canEditSettings && workspaceName.trim()) {
        await api.request('/api/settings/workspace', {
          method: 'PATCH',
          body: JSON.stringify({ name: workspaceName.trim() }),
        })
      }

      if (profileData?.emailVerificationSent) {
        toast.info('Yangi email manzilingizga tasdiqlash havolasi yuborildi. Iltimos, pochtangizni tekshiring.')
      } else {
        toast.success('O\'zgarishlar muvaffaqiyatli saqlandi')
        window.dispatchEvent(new CustomEvent('crm:profile-updated'))
      }

      setPassword('')
      if (profileData?.user) {
        setUserName(profileData.user.name ?? '')
        setUserEmail(profileData.user.email ?? '')
        setAvatarUrl(profileData.user.avatarUrl ?? '')
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Xatolik yuz berdi'
      setError(msg)
      toast.error(msg)
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <div className="space-y-6">
        <Card>
          <CardContent className="py-6 space-y-4">
            <Skeleton className="h-6 w-48" />
            <Skeleton className="h-20 w-20 rounded-full" />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="py-6 space-y-3">
            <Skeleton className="h-6 w-64" />
            <Skeleton className="h-10 w-full max-w-md" />
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Profile Settings - Visible to everyone */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <UserIcon className="h-5 w-5 text-muted-foreground" />
            <div>
              <CardTitle>Profil sozlamalari</CardTitle>
              <CardDescription>Shaxsiy ma'lumotlaringiz va hisob xavfsizligini boshqaring.</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
            <div className="flex items-center gap-4">
              <Avatar className="h-20 w-20 border">
                <AvatarImage src={avatarUrl} />
                <AvatarFallback className="bg-muted text-muted-foreground text-xl font-medium">
                  {userName?.charAt(0) || userEmail?.charAt(0)}
                </AvatarFallback>
              </Avatar>
              <div className="space-y-2">
                <Label htmlFor="avatar-upload">Profil rasmi</Label>
                <div className="flex items-center gap-2">
                  <Input
                    id="avatar-upload"
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handleAvatarUpload(e)}
                    className="max-w-md h-8 text-xs cursor-pointer"
                    disabled={uploading}
                  />
                  {uploading && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
                </div>
                <p className="text-[10px] text-muted-foreground">JPG, PNG yoki GIF. Maksimal 2MB.</p>
              </div>
            </div>


          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="user-name">To'liq ism</Label>
              <div className="relative">
                <UserIcon className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  id="user-name"
                  value={userName}
                  onChange={(e) => setUserName(e.target.value)}
                  placeholder="Ism sharif"
                  className="pl-9"
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="user-email">Email manzili</Label>
              <div className="relative">
                <Mail className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  id="user-email"
                  type="email"
                  value={userEmail}
                  onChange={(e) => setUserEmail(e.target.value)}
                  placeholder="pochta@manzil.uz"
                  className="pl-9"
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="user-role">Sizning rolingiz</Label>
              <Input
                id="user-role"
                value={roleLabel}
                disabled
                className="max-w-md bg-muted"
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="password">Yangi parol</Label>
            <div className="relative">
              <Lock className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Joriy parolni qoldirish uchun bo'sh qoldiring"
                className="pl-9 max-w-md"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Workspace Settings - Only editable by Admin */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Building2 className="h-5 w-5 text-muted-foreground" />
            <div>
              <CardTitle>Ish maydoni sozlamalari</CardTitle>
              <CardDescription>
                {canEditSettings 
                  ? 'Ish maydoni nomi va umumiy sozlamalarni boshqaring.' 
                  : 'Joriy ish maydoni ma\'lumotlarini ko\'rish.'}
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="workspace-name">Ish maydoni nomi</Label>
            <Input
              id="workspace-name"
              value={workspaceName}
              onChange={(e) => setWorkspaceName(e.target.value)}
              placeholder="Ish maydoni nomini kiriting"
              disabled={!canEditSettings}
              className="max-w-md"
            />
            {!canEditSettings && (
              <p className="text-xs text-muted-foreground">Sizda ish maydoni sozlamalarini tahrirlash huquqi yo&apos;q.</p>
            )}
          </div>
        </CardContent>
      </Card>

      <div className="flex items-center justify-end">
        <Button onClick={() => void handleSaveProfile()} disabled={saving}>
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          <span className="ml-2">Barcha o'zgarishlarni saqlash</span>
        </Button>
      </div>
    </div>
  )
}

export default GeneralSettings
