'use client'

import { useEffect, useState } from 'react'
import { Loader2, Save, User as UserIcon, Building2 } from 'lucide-react'
import { toast } from 'sonner'

import { api } from '@/lib/client/api'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { ProfileAccountFields } from '@/components/settings/ProfileAccountFields'
import { ProfileAvatarSettings } from '@/components/settings/ProfileAvatarSettings'
import { ProfileBackgroundSettings } from '@/components/settings/ProfileBackgroundSettings'
import { AppearanceAccentSettings } from '@/components/settings/AppearanceAccentSettings'
import { DEFAULT_ACCENT_COLOR, normalizeAccentColor } from '@/lib/theme/accent-colors'

interface GeneralSettingsProps {
  userRole: string | null
  canEditSettings: boolean
}

const PROFILE_IMAGE_TYPES = new Set(['image/jpeg', 'image/png'])

const GeneralSettings = ({ userRole, canEditSettings }: GeneralSettingsProps) => {
  const [workspaceName, setWorkspaceName] = useState('')
  const [userName, setUserName] = useState('')
  const [userEmail, setUserEmail] = useState('')
  const [password, setPassword] = useState('')
  const [currentPassword, setCurrentPassword] = useState('')
  const [avatarUrl, setAvatarUrl] = useState('')
  const [backgroundImageUrl, setBackgroundImageUrl] = useState('')
  const [accentColor, setAccentColor] = useState(DEFAULT_ACCENT_COLOR)
  const [uploading, setUploading] = useState(false)
  const [backgroundUploading, setBackgroundUploading] = useState(false)
  
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [, setError] = useState<string | null>(null)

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

  const persistDashboardBackground = async (nextUrl: string | null) => {
    await api.request("/api/me", {
      method: "PATCH",
      body: JSON.stringify({
        dashboardConfig: {
          backgroundImageUrl: nextUrl?.trim() ? nextUrl.trim() : null,
        },
      }),
    })
    window.dispatchEvent(new CustomEvent("crm:profile-updated"))
  }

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
      setBackgroundImageUrl(meData.user.dashboardConfig?.backgroundImageUrl || '')
      setAccentColor(normalizeAccentColor(meData.user.dashboardConfig?.accentColor ?? DEFAULT_ACCENT_COLOR))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Xatolik yuz berdi')
    } finally {
      setLoading(false)
    }
  }

  const handleBackgroundUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    if (!PROFILE_IMAGE_TYPES.has(file.type)) {
      toast.error('Faqat JPG yoki PNG rasm yuklash mumkin')
      e.target.value = ''
      return
    }

    setBackgroundUploading(true)
    setError(null)

    try {
      const { url } = await api.upload.file(file)
      setBackgroundImageUrl(url)
      await persistDashboardBackground(url)
      toast.success("Fon rasmi saqlandi va dashboard uchun qo‘llandi")
      e.target.value = ''
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Xatolik yuz berdi'
      setError(msg)
      toast.error(msg)
    } finally {
      setBackgroundUploading(false)
    }
  }

  const handleRemoveBackground = async () => {
    setBackgroundImageUrl("")
    try {
      await persistDashboardBackground(null)
      toast.success("Fon rasmi olib tashlandi")
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Xatolik yuz berdi"
      toast.error(msg)
    }
  }

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    if (!PROFILE_IMAGE_TYPES.has(file.type)) {
      toast.error('Faqat JPG yoki PNG rasm yuklash mumkin')
      e.target.value = ''
      return
    }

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
    if (password && !currentPassword) {
      toast.error("Parolni o'zgartirish uchun joriy parolni kiriting")
      return
    }
    setSaving(true)
    setError(null)
    try {
      const profilePayload = {
        name: userName.trim(),
        email: userEmail.trim(),
        password: password || undefined,
        currentPassword: password ? currentPassword : undefined,
        avatarUrl: avatarUrl.trim() || null,
        dashboardConfig: {
          accentColor,
          backgroundImageUrl: backgroundImageUrl.trim() || null,
        },
      }

      const profileData = await api.request<{
        user?: {
          id: string
          email: string
          name: string | null
          avatarUrl: string | null
          dashboardConfig?: {
            accentColor?: string | null
            backgroundImageUrl?: string | null
          }
        }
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
      }

      setPassword('')
      setCurrentPassword('')
      if (profileData?.user) {
        setUserName(profileData.user.name ?? '')
        setUserEmail(profileData.user.email ?? '')
        setAvatarUrl(profileData.user.avatarUrl ?? '')
        setBackgroundImageUrl(profileData.user.dashboardConfig?.backgroundImageUrl ?? '')
        setAccentColor(normalizeAccentColor(profileData.user.dashboardConfig?.accentColor ?? DEFAULT_ACCENT_COLOR))
      }
      window.dispatchEvent(new CustomEvent('crm:profile-updated'))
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
            <UserIcon className="h-5 w-5 text-neutral-500 dark:text-neutral-400" />
            <div>
              <CardTitle>Profil sozlamalari</CardTitle>
              <CardDescription>Shaxsiy ma'lumotlaringiz va hisob xavfsizligini boshqaring.</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          <ProfileAvatarSettings
            avatarUrl={avatarUrl}
            userEmail={userEmail}
            userName={userName}
            uploading={uploading}
            onUpload={(e) => void handleAvatarUpload(e)}
          />
          <ProfileBackgroundSettings
            backgroundImageUrl={backgroundImageUrl}
            uploading={backgroundUploading}
            onRemove={() => void handleRemoveBackground()}
            onUpload={(e) => void handleBackgroundUpload(e)}
          />

          <ProfileAccountFields
            currentPassword={currentPassword}
            setCurrentPassword={setCurrentPassword}
            password={password}
            roleLabel={roleLabel}
            setPassword={setPassword}
            setUserEmail={setUserEmail}
            setUserName={setUserName}
            userEmail={userEmail}
            userName={userName}
          />
        </CardContent>
      </Card>

      <AppearanceAccentSettings
        accentColor={accentColor}
        onAccentColorChange={setAccentColor}
      />

      {/* Workspace Settings - Only editable by Admin */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Building2 className="h-5 w-5 text-neutral-500 dark:text-neutral-400" />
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
              <p className="text-xs text-neutral-500 dark:text-neutral-400">Sizda ish maydoni sozlamalarini tahrirlash huquqi yo&apos;q.</p>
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
