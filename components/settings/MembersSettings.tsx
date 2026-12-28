'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Loader2, MailCheck, UserPlus, Trash, Shield, ShieldAlert } from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useConfirmDialog } from '@/components/ui/confirm-dialog'
import { api, ApiError } from '@/lib/client/api'
import { Role, type WorkspaceRole } from '@/lib/shared/workspace-role'
import {
  isCallCenterDepartmentName,
  isDocumentsDepartmentName,
  isDocumentRoleName,
  isOperatorRoleName,
  isSalesDepartmentName,
  isSellerRoleName,
} from '@/lib/shared/business-rules'

interface CustomRole {
  id: string
  name: string
  description?: string | null
  isDefault?: boolean
}

interface Member {
  id: string
  role: WorkspaceRole
  customRoleId?: string | null
  customRole?: CustomRole | null
  branchId: string | null
  departmentId: string | null
  orgUnitId?: string | null
  user: {
    id: string
    email: string
    name: string | null
  }
  branch?: {
    id: string
    name: string
  }
  department?: {
    id: string
    name: string
  }
  orgUnit?: {
    id: string
    name: string
    type: string
    parentId: string | null
  } | null
}

interface OrgUnitOption {
  id: string
  name: string
  type: string
  parentId: string | null
}

const NEW_ROLE_VALUE = '__new_role__'
const UNASSIGNED_ROLE_VALUE = '__unassigned_role__'
const LEGACY_RESERVED_ROLE_NAMES = new Set(['agent', 'manager', 'member', 'custom'])

function isDepartmentOrgUnit(unit: OrgUnitOption) {
  return unit.type === 'DEPARTMENT'
}

const MembersSettings = () => {
  const { confirmAsync } = useConfirmDialog()
  const [members, setMembers] = useState<Member[]>([])
  const [customRoles, setCustomRoles] = useState<CustomRole[]>([])
  const [orgUnits, setOrgUnits] = useState<OrgUnitOption[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [currentUserRole, setCurrentUserRole] = useState<WorkspaceRole | null>(null)
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)
  const [membersPermissions, setMembersPermissions] = useState<Record<string, boolean>>({})
  const [canManageRoles, setCanManageRoles] = useState(false)

  const [inviteEmail, setInviteEmail] = useState('')
  // Taklif uchun default rol hech qachon admin emas — birinchi oddiy rol avtomatik tanlanadi.
  const [inviteRoleSelection, setInviteRoleSelection] = useState<string>('')
  const [inviteNewRoleName, setInviteNewRoleName] = useState('')
  const [inviteOrgUnitId, setInviteOrgUnitId] = useState<string | 'none'>('none')
  const [inviting, setInviting] = useState(false)
  const [lastInvitedEmail, setLastInvitedEmail] = useState<string | null>(null)
  const [newRoleDialogMember, setNewRoleDialogMember] = useState<Member | null>(null)
  const [newRoleName, setNewRoleName] = useState('')
  const [creatingRoleForMember, setCreatingRoleForMember] = useState(false)

  const selectableCustomRoles = useMemo(
    () =>
      customRoles.filter((r) => {
        const normalizedName = r.name.trim().toLowerCase()
        return normalizedName !== 'admin' && !LEGACY_RESERVED_ROLE_NAMES.has(normalizedName)
      }),
    [customRoles]
  )

  const findDepartmentIdForRoleName = useCallback(
    (roleName: string): string | null => {
      const matcher = isOperatorRoleName(roleName)
        ? isCallCenterDepartmentName
        : isSellerRoleName(roleName)
          ? isSalesDepartmentName
          : isDocumentRoleName(roleName)
            ? isDocumentsDepartmentName
          : null

      if (!matcher) {
        return null
      }

      return orgUnits.find((unit) => matcher(unit.name))?.id ?? null
    },
    [orgUnits]
  )

  const getRoleNameFromSelection = useCallback(
    (selection: string): string | null => {
      if (selection === 'admin' || selection === UNASSIGNED_ROLE_VALUE) {
        return null
      }
      if (selection === NEW_ROLE_VALUE) {
        return inviteNewRoleName.trim() || null
      }
      if (selection.startsWith('role:')) {
        const roleId = selection.replace('role:', '')
        return customRoles.find((role) => role.id === roleId)?.name ?? null
      }
      return null
    },
    [customRoles, inviteNewRoleName]
  )

  const handleInviteRoleSelectionChange = useCallback(
    (selection: string) => {
      setInviteRoleSelection(selection)
      const roleName = getRoleNameFromSelection(selection)
      const departmentId = roleName ? findDepartmentIdForRoleName(roleName) : null
      if (departmentId) {
        setInviteOrgUnitId(departmentId)
      }
    },
    [findDepartmentIdForRoleName, getRoleNameFromSelection]
  )

  const showForbiddenToast = useCallback((message?: string) => {
    toast.warning(message || "Sizda bu amalni bajarish huquqi yo'q")
  }, [])

  const isCurrentUserAdmin = currentUserRole === Role.admin
  const canViewMembers = !!membersPermissions.view || isCurrentUserAdmin
  const canCreateMembers = !!membersPermissions.create || isCurrentUserAdmin
  const canEditMembers = !!membersPermissions.edit || isCurrentUserAdmin
  const canDeleteMembers = !!membersPermissions.delete || isCurrentUserAdmin

  // Server siyosati bilan mos: o'z rolini hech kim o'zgartira olmaydi,
  // admin rolini faqat workspace admini bera oladi yoki olib qo'ya oladi.
  const canChangeMemberRole = (member: Member) => {
    if (!canEditMembers) return false
    if (currentUserId && member.user.id === currentUserId) return false
    if (member.role === Role.admin && !isCurrentUserAdmin) return false
    return true
  }

  const canRemoveMember = (member: Member) => {
    if (!canDeleteMembers) return false
    if (member.role === Role.admin && !isCurrentUserAdmin) return false
    return true
  }

  useEffect(() => {
    if (inviteRoleSelection) return
    const firstRole = selectableCustomRoles[0]
    if (firstRole) {
      setInviteRoleSelection(`role:${firstRole.id}`)
    }
  }, [inviteRoleSelection, selectableCustomRoles])

  const loadPermissions = useCallback(async () => {
    try {
      const res = await fetch('/api/me/permissions', { credentials: 'include', cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          showForbiddenToast(typeof data.error === 'string' ? data.error : undefined)
        }
        setMembersPermissions({})
        setCanManageRoles(false)
        return
      }
      setMembersPermissions(data.permissions?.members || {})
      // Yangi rol yaratish (members sahifasidan ham) rollarni boshqarish huquqini talab qiladi
      setCanManageRoles(Boolean(data.permissions?.settings?.edit))
    } catch {
      setMembersPermissions({})
      setCanManageRoles(false)
    }
  }, [showForbiddenToast])

  const loadCurrentUser = useCallback(async () => {
    try {
      const res = await fetch('/api/me', { credentials: 'include', cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          showForbiddenToast(typeof data.error === 'string' ? data.error : undefined)
        }
        setCurrentUserRole(null)
        return
      }
      if (data.membership?.role) {
        setCurrentUserRole(data.membership.role as WorkspaceRole)
      }
      setCurrentUserId(typeof data.user?.id === 'string' ? data.user.id : null)
    } catch {
      setCurrentUserRole(null)
    }
  }, [showForbiddenToast])

  const loadCustomRoles = useCallback(async () => {
    try {
      const res = await fetch('/api/roles?includePermissions=false', { credentials: 'include', cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          showForbiddenToast(typeof data.error === 'string' ? data.error : undefined)
        }
        return
      }
      setCustomRoles(Array.isArray(data.roles) ? data.roles : [])
    } catch {
      setCustomRoles([])
    }
  }, [showForbiddenToast])

  const loadOrgUnits = useCallback(async () => {
    try {
      const res = await fetch('/api/org-structure', { credentials: 'include', cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          showForbiddenToast(typeof data.error === 'string' ? data.error : undefined)
        }
        return
      }
      const nextUnits = Array.isArray(data.flatUnits)
        ? (data.flatUnits as OrgUnitOption[]).filter(isDepartmentOrgUnit)
        : []
      setOrgUnits(nextUnits)
      setInviteOrgUnitId((prev) => (prev !== 'none' && nextUnits.some((unit) => unit.id === prev) ? prev : 'none'))
    } catch {
      setOrgUnits([])
    }
  }, [showForbiddenToast])

  const loadMembers = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch('/api/settings/workspace/members', { credentials: 'include', cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          showForbiddenToast(typeof data.error === 'string' ? data.error : undefined)
        }
        throw new Error(data.error || 'Failed to load members')
      }
      setMembers(data.members)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load members')
    } finally {
      setLoading(false)
    }
  }, [showForbiddenToast])

  useEffect(() => {
    void Promise.all([loadMembers(), loadCurrentUser(), loadCustomRoles(), loadPermissions(), loadOrgUnits()])

    const handleUpdate = () => {
      void loadCurrentUser()
      void loadPermissions()
      void loadOrgUnits()
      void loadCustomRoles()
    }

    const handleProfileUpdate = () => {
      void loadMembers()
      void loadCurrentUser()
      void loadCustomRoles()
      void loadPermissions()
    }

    window.addEventListener('crm:branches-updated', handleUpdate)
    window.addEventListener('crm:profile-updated', handleProfileUpdate)

    return () => {
      window.removeEventListener('crm:branches-updated', handleUpdate)
      window.removeEventListener('crm:profile-updated', handleProfileUpdate)
    }
  }, [loadCurrentUser, loadCustomRoles, loadMembers, loadOrgUnits, loadPermissions])

  const buildRolePayload = (selection: string, newRoleName?: string) => {
    if (selection === 'admin') {
      return { type: 'admin' as const }
    }

    if (selection === UNASSIGNED_ROLE_VALUE) {
      throw new Error('Rolni tanlang')
    }

    if (selection === NEW_ROLE_VALUE) {
      const trimmed = (newRoleName || '').trim()
      if (!trimmed) {
        throw new Error('Yangi rol nomini kiriting')
      }
      return { type: 'custom' as const, customRoleName: trimmed }
    }

    if (selection.startsWith('role:')) {
      const roleId = selection.replace('role:', '')
      if (!roleId) {
        throw new Error('Rolni tanlang')
      }
      return { type: 'custom' as const, customRoleId: roleId }
    }

    throw new Error('Rolni tanlang')
  }

  const handleInvite = async () => {
    const email = inviteEmail.trim()
    if (!email) return
    setInviting(true)
    setError(null)
    setLastInvitedEmail(null)
    try {
      const rolePayload = buildRolePayload(inviteRoleSelection, inviteNewRoleName)
      // Setup havolasi API javobida qaytarilmaydi — u faqat taklif qilingan emailga yuboriladi.
      await api.request<{ invitation?: { emailSent?: boolean; resent?: boolean } }>('/api/settings/workspace/members', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          email,
          role: rolePayload,
          orgUnitId: inviteOrgUnitId === 'none' ? null : inviteOrgUnitId,
        }),
      })

      setLastInvitedEmail(email)
      toast.success('Taklif emailga yuborildi')
      setInviteEmail('')
      setInviteRoleSelection('')
      setInviteNewRoleName('')
      await Promise.all([loadMembers(), loadCustomRoles()])
    } catch (err) {
      // Email yuborilmasa (502 INVITE_EMAIL_FAILED) server hech narsa saqlamaydi — forma saqlanadi, qayta urinish mumkin.
      // 403 xatolarida api.request ogohlantirish toast'ini o'zi ko'rsatadi.
      const message = err instanceof Error ? err.message : 'Taklif yuborishda xatolik'
      setError(message)
      if (err instanceof ApiError && err.status === 502) {
        toast.error(message)
      }
    } finally {
      setInviting(false)
    }
  }

  const handleUpdateMember = async (
    memberId: string,
    updates: {
      role?: { type: 'admin' } | { type: 'custom'; customRoleId?: string; customRoleName?: string }
      orgUnitId?: string | null
    }
  ) => {
    setError(null)
    try {
      await api.request('/api/settings/workspace/members', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ memberId, ...updates }),
      })
      await Promise.all([loadMembers(), loadCustomRoles()])
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update member')
    }
  }

  const handleRoleChange = async (member: Member, value: string) => {
    if (value === UNASSIGNED_ROLE_VALUE) {
      return
    }

    if (value === NEW_ROLE_VALUE) {
      setNewRoleDialogMember(member)
      setNewRoleName('')
      return
    }

    if (value === 'admin') {
      if (!isCurrentUserAdmin) {
        showForbiddenToast('Admin rolini faqat workspace administratori bera oladi')
        return
      }
      await handleUpdateMember(member.id, { role: { type: 'admin' } })
      return
    }

    if (value.startsWith('role:')) {
      const roleId = value.replace('role:', '')
      const roleName = getRoleNameFromSelection(value)
      const departmentId = roleName ? findDepartmentIdForRoleName(roleName) : null
      await handleUpdateMember(member.id, {
        role: { type: 'custom', customRoleId: roleId },
        ...(departmentId ? { orgUnitId: departmentId } : {}),
      })
    }
  }

  const handleRemove = async (memberId: string) => {
    const confirmed = await confirmAsync({
      title: "Xodimni olib tashlash",
      message: "Ushbu xodimni olib tashlamoqchimisiz?",
      confirmLabel: "Olib tashlash",
      cancelLabel: "Bekor qilish",
      variant: "destructive",
    })
    if (!confirmed) return
    setError(null)
    try {
      await api.request(`/api/settings/workspace/members?id=${memberId}`, {
        method: 'DELETE',
        credentials: 'include',
      })
      await loadMembers()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load members')
    }
  }

  const handleCreateRoleForMember = async () => {
    if (!newRoleDialogMember) return
    const trimmedRoleName = newRoleName.trim()
    if (!trimmedRoleName) {
      setError('Yangi rol nomini kiriting')
      return
    }

    setCreatingRoleForMember(true)
    try {
      await handleUpdateMember(newRoleDialogMember.id, {
        role: { type: 'custom', customRoleName: trimmedRoleName },
      })
      setNewRoleDialogMember(null)
      setNewRoleName('')
    } finally {
      setCreatingRoleForMember(false)
    }
  }

  const getRoleIcon = (role: WorkspaceRole) => {
    if (role === Role.admin) {
      return <ShieldAlert className="h-4 w-4 text-red-500" />
    }
    return <Shield className="h-4 w-4 text-emerald-500" />
  }

  const getMemberRoleName = (member: Member) => {
    if (member.role === Role.admin) return 'Admin'
    const normalizedCustomRoleName = member.customRole?.name?.trim().toLowerCase() || ''
    if (LEGACY_RESERVED_ROLE_NAMES.has(normalizedCustomRoleName)) return 'Rol biriktirilmagan'
    return member.customRole?.name || 'Rol biriktirilmagan'
  }

  const getMemberRoleSelectValue = (member: Member) => {
    if (member.role === Role.admin) return 'admin'
    const normalizedCustomRoleName = member.customRole?.name?.trim().toLowerCase() || ''
    if (LEGACY_RESERVED_ROLE_NAMES.has(normalizedCustomRoleName)) return UNASSIGNED_ROLE_VALUE
    if (member.customRole?.id) return `role:${member.customRole.id}`
    return UNASSIGNED_ROLE_VALUE
  }

  const getMemberDepartmentName = (member: Member) => {
    if (member.orgUnit?.type === 'DEPARTMENT') return member.orgUnit.name
    return member.department?.name || "Bo'limsiz"
  }

  const getMemberDepartmentSelectValue = (member: Member) => {
    if (member.orgUnit?.type === 'DEPARTMENT' && member.orgUnitId) return member.orgUnitId
    return 'none'
  }

  if (!loading && !canViewMembers) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Jamoa a&apos;zolari</CardTitle>
          <CardDescription>Bu bo&apos;limga kirish huquqingiz yo&apos;q.</CardDescription>
        </CardHeader>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Jamoa a&apos;zolari</CardTitle>
        <CardDescription>Jamoangizni boshqaring, yangi a&apos;zolarni taklif qiling va kirish huquqlarini nazorat qiling.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {canCreateMembers && (
          <Card className="border-border/70 bg-neutral-200/20 dark:bg-neutral-800/20 shadow-none">
            <CardHeader className="pb-4">
              <CardTitle className="text-base">Yangi a&apos;zo taklif qilish</CardTitle>
              <CardDescription>Email, rol va bo&apos;limni biriktirib taklif yuboring.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 xl:grid-cols-[minmax(0,1.3fr)_220px_220px_auto]">
                <div className="space-y-1">
                <Label htmlFor="invite-email">Email manzili</Label>
                <Input
                  id="invite-email"
                  type="email"
                  placeholder="foydalanuvchi@misol.uz"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                />
              </div>

                <div className="space-y-1">
                  <Label htmlFor="invite-role">Rol</Label>
                  <Select value={inviteRoleSelection} onValueChange={handleInviteRoleSelectionChange}>
                    <SelectTrigger id="invite-role">
                      <SelectValue placeholder="Rolni tanlang" />
                    </SelectTrigger>
                    <SelectContent>
                      {isCurrentUserAdmin && <SelectItem value="admin">Admin</SelectItem>}
                      {selectableCustomRoles.map((r) => (
                        <SelectItem key={r.id} value={`role:${r.id}`}>
                          {r.name}
                        </SelectItem>
                      ))}
                      {(canManageRoles || isCurrentUserAdmin) && (
                        <SelectItem value={NEW_ROLE_VALUE}>+ Yangi rol yaratish</SelectItem>
                      )}
                    </SelectContent>
                  </Select>
                </div>

                {inviteRoleSelection === NEW_ROLE_VALUE && (
                  <div className="space-y-1">
                    <Label htmlFor="invite-new-role">Yangi rol nomi</Label>
                    <Input
                      id="invite-new-role"
                      value={inviteNewRoleName}
                      onChange={(e) => setInviteNewRoleName(e.target.value)}
                      placeholder="Masalan: operator"
                    />
                  </div>
                )}

                <div className="space-y-1">
                  <Label>Bo&apos;lim</Label>
                  <Select value={inviteOrgUnitId} onValueChange={setInviteOrgUnitId}>
                    <SelectTrigger>
                      <SelectValue placeholder="Bo'limni tanlang" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Bo&apos;limsiz</SelectItem>
                      {orgUnits.map((orgUnit) => (
                        <SelectItem key={orgUnit.id} value={orgUnit.id}>
                          {orgUnit.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex items-end">
                  <Button onClick={() => void handleInvite()} disabled={inviting || !inviteEmail.trim() || !inviteRoleSelection} className="w-full gap-2 sm:w-auto">
                    {inviting ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
                    Taklif qilish
                  </Button>
                </div>
              </div>

              {lastInvitedEmail && (
                <div className="flex items-start gap-3 rounded-lg border border-emerald-500/20 bg-emerald-500/10 p-4">
                  <MailCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
                  <div className="flex flex-col gap-1">
                    <p className="text-sm font-medium text-emerald-800 dark:text-emerald-400">Taklif emailga yuborildi</p>
                    <p className="text-xs text-emerald-700 dark:text-emerald-500">
                      {lastInvitedEmail} manziliga kirish havolasi yuborildi. Havola faqat shu email egasiga yuboriladi.
                    </p>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {error && (
          <div className="rounded-lg border border-red-500/20 bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-400">
            {error}
          </div>
        )}

        <Card className="border-border/70 bg-neutral-50/85 dark:bg-neutral-900/65 shadow-none">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <CardTitle className="text-base">Ish maydoni a&apos;zolari</CardTitle>
                <CardDescription>Rollar, bo&apos;limlar va kirish darajasini shu yerdan boshqaring.</CardDescription>
              </div>
              <Badge variant="secondary">{members.length} ta a&apos;zo</Badge>
            </div>
          </CardHeader>
          <CardContent>
          {loading ? (
            <div className="flex items-center gap-2 text-neutral-500 dark:text-neutral-400 text-sm py-4">
              <Loader2 className="h-4 w-4 animate-spin" /> A&apos;zolar yuklanmoqda...
            </div>
          ) : (
            <div className="overflow-hidden rounded-lg border border-border/70">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Foydalanuvchi</TableHead>
                    <TableHead>Rol</TableHead>
                    <TableHead>Bo&apos;lim</TableHead>
                    <TableHead className="w-[360px] text-right">Amallar</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {members.map((member) => (
                    <TableRow key={member.id}>
                      <TableCell className="align-top">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-neutral-950 dark:text-neutral-50">{member.user.name || 'Nomsiz foydalanuvchi'}</span>
                            {getRoleIcon(member.role)}
                            <Badge variant="outline" className="font-normal">
                              {getMemberRoleName(member)}
                            </Badge>
                          </div>
                          <div className="text-sm text-neutral-500 dark:text-neutral-400">{member.user.email}</div>
                        </div>
                      </TableCell>
                      <TableCell className="align-top">
                        <Badge variant={member.role === Role.admin ? 'default' : 'secondary'}>
                          {member.role === Role.admin ? 'Admin' : 'Custom'}
                        </Badge>
                      </TableCell>
                      <TableCell className="align-top">
                        <div className="flex flex-wrap gap-2">
                          <Badge variant="secondary">
                            {getMemberDepartmentName(member)}
                          </Badge>
                        </div>
                      </TableCell>
                      <TableCell className="align-top">
                        <div className="flex flex-wrap justify-end gap-2">
                          <Select
                            value={getMemberRoleSelectValue(member)}
                            onValueChange={(v) => { void handleRoleChange(member, v) }}
                            disabled={!canChangeMemberRole(member)}
                          >
                            <SelectTrigger
                              className="h-9 w-[220px]"
                              title={
                                currentUserId && member.user.id === currentUserId
                                  ? "O'zingizning rolingizni o'zgartira olmaysiz"
                                  : member.role === Role.admin && !isCurrentUserAdmin
                                    ? "Admin rolini faqat workspace administratori o'zgartira oladi"
                                    : undefined
                              }
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {(isCurrentUserAdmin || member.role === Role.admin) && (
                                <SelectItem value="admin">Admin</SelectItem>
                              )}
                              <SelectItem value={UNASSIGNED_ROLE_VALUE}>Rol biriktirilmagan</SelectItem>
                              {selectableCustomRoles.map((r) => (
                                <SelectItem key={r.id} value={`role:${r.id}`}>
                                  {r.name}
                                </SelectItem>
                              ))}
                              {(canManageRoles || isCurrentUserAdmin) && (
                                <SelectItem value={NEW_ROLE_VALUE}>+ Yangi rol yaratish</SelectItem>
                              )}
                            </SelectContent>
                          </Select>

                          <Select
                            value={getMemberDepartmentSelectValue(member)}
                            onValueChange={(value) => { void handleUpdateMember(member.id, { orgUnitId: value === 'none' ? null : value }) }}
                            disabled={!canEditMembers}
                          >
                            <SelectTrigger className="h-9 w-[220px]">
                              <SelectValue placeholder="Bo'lim" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="none">Bo&apos;limsiz</SelectItem>
                              {orgUnits.map((orgUnit) => (
                                <SelectItem key={orgUnit.id} value={orgUnit.id}>{orgUnit.name}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>

                          {canRemoveMember(member) && (
                            <Button variant="ghost" size="icon" className="h-9 w-9 text-neutral-500 dark:text-neutral-400 hover:text-red-600" onClick={() => void handleRemove(member.id)}>
                              <Trash className="h-4 w-4" />
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}

                  {members.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={4} className="h-24 text-center text-sm text-neutral-500 dark:text-neutral-400 italic">
                        A&apos;zolar topilmadi.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          )}
          </CardContent>
        </Card>
      </CardContent>
      <Dialog
        open={Boolean(newRoleDialogMember)}
        onOpenChange={(open) => {
          if (!open) {
            setNewRoleDialogMember(null)
            setNewRoleName('')
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Yangi rol yaratish</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="member-new-role-name">Rol nomi</Label>
            <Input
              id="member-new-role-name"
              value={newRoleName}
              onChange={(event) => setNewRoleName(event.target.value)}
              placeholder="Masalan: operator"
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setNewRoleDialogMember(null)
                setNewRoleName('')
              }}
            >
              Bekor
            </Button>
            <Button type="button" onClick={() => void handleCreateRoleForMember()} disabled={creatingRoleForMember}>
              {creatingRoleForMember ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Saqlash
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}

export default MembersSettings
