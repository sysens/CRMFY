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
import { fetchWithNetworkError } from '@/lib/client/error-handling'
import { useUnsavedChanges } from './unsaved-changes'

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
  isActive?: boolean
}

const NEW_ROLE_VALUE = '__new_role__'
const UNASSIGNED_ROLE_VALUE = '__unassigned_role__'
const NEW_ROLE_ACCESS_HINT =
  "Yangi rol barcha bo'limlarni, jumladan sozlamalar va xodimlarni ko'rish huquqi bilan yaratiladi. Aniq huquqlarni Sozlamalar → Rollar bo'limida belgilang."
const LEGACY_RESERVED_ROLE_NAMES = new Set(['agent', 'manager', 'member', 'custom'])

function isAssignableOrgUnit(unit: OrgUnitOption) {
  return (unit.type === 'DEPARTMENT' || unit.type === 'BRANCH') && unit.isActive !== false
}

/** Xodim biriktirilgan bo'lim yoki filial; asosiy tuzilmadagi xodim — "Bo'limsiz" */
function getMemberOrgUnit(member: Member): OrgUnitOption | null {
  return member.orgUnit && member.orgUnit.type !== 'ROOT' ? member.orgUnit : null
}

const MembersSettings = () => {
  const { confirmAsync } = useConfirmDialog()
  const [members, setMembers] = useState<Member[]>([])
  const [customRoles, setCustomRoles] = useState<CustomRole[]>([])
  const [orgUnits, setOrgUnits] = useState<OrgUnitOption[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [currentUserRole, setCurrentUserRole] = useState<WorkspaceRole | null>(null)
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)
  const [membersPermissions, setMembersPermissions] = useState<Record<string, boolean>>({})
  const [canManageRoles, setCanManageRoles] = useState(false)

  const [inviteEmail, setInviteEmail] = useState('')
  // Taklif uchun default rol hech qachon admin emas — birinchi oddiy rol avtomatik tanlanadi.
  const [inviteRoleSelection, setInviteRoleSelection] = useState<string>('')
  const [inviteNewRoleName, setInviteNewRoleName] = useState('')
  // null — bo'lim qo'lda tanlanmagan, tanlangan rolga mosi olinadi
  const [inviteOrgUnitId, setInviteOrgUnitId] = useState<string | null>(null)
  const [inviting, setInviting] = useState(false)
  const [lastInvitedEmail, setLastInvitedEmail] = useState<string | null>(null)
  const [newRoleDialogMember, setNewRoleDialogMember] = useState<Member | null>(null)
  const [newRoleName, setNewRoleName] = useState('')
  const [creatingRoleForMember, setCreatingRoleForMember] = useState(false)
  useUnsavedChanges(Boolean(inviteEmail.trim() || inviteNewRoleName.trim()))

  const selectableCustomRoles = useMemo(
    () =>
      customRoles.filter((r) => {
        const normalizedName = r.name.trim().toLowerCase()
        return normalizedName !== 'admin' && !LEGACY_RESERVED_ROLE_NAMES.has(normalizedName)
      }),
    [customRoles]
  )

  const assignableOrgUnits = useMemo(() => orgUnits.filter(isAssignableOrgUnit), [orgUnits])

  const getOrgUnitLabel = (unit: OrgUnitOption) => {
    if (unit.type === 'BRANCH') return `${unit.name} (filial)`
    // Filiallarda bir xil nomli bo'limlar bo'ladi, shuning uchun filial nomi ham ko'rsatiladi
    const branch = orgUnits.find((candidate) => candidate.id === unit.parentId && candidate.type === 'BRANCH')
    return branch ? `${unit.name} (${branch.name})` : unit.name
  }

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

      // Bir nechta filialda shunday bo'lim bo'lsa, keraklisini admin o'zi tanlaydi
      const matches = assignableOrgUnits.filter((unit) => unit.type === 'DEPARTMENT' && matcher(unit.name))
      return matches.length === 1 ? matches[0].id : null
    },
    [assignableOrgUnits]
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
      if (roleName && findDepartmentIdForRoleName(roleName)) {
        setInviteOrgUnitId(null)
      }
    },
    [findDepartmentIdForRoleName, getRoleNameFromSelection]
  )

  const inviteRoleName = getRoleNameFromSelection(inviteRoleSelection)
  const selectedInviteOrgUnitId =
    inviteOrgUnitId ?? (inviteRoleName && findDepartmentIdForRoleName(inviteRoleName)) ?? 'none'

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

  const canChangeMemberDepartment = (member: Member) =>
    canEditMembers && (isCurrentUserAdmin || member.user.id !== currentUserId)

  const canRemoveMember = (member: Member) => {
    if (!canDeleteMembers) return false
    if (member.user.id === currentUserId) return false
    if (member.role === Role.admin && !isCurrentUserAdmin) return false
    return true
  }

  const firstRole = selectableCustomRoles[0]
  if (!inviteRoleSelection && firstRole) {
    setInviteRoleSelection(`role:${firstRole.id}`)
  }

  const loadPermissions = useCallback(() =>
    fetchWithNetworkError('/api/me/permissions', { credentials: 'include', cache: 'no-store' }).then(async (res) => {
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
    }).catch(() => {
      setMembersPermissions({})
      setCanManageRoles(false)
    }), [showForbiddenToast])

  const loadCurrentUser = useCallback(() =>
    fetchWithNetworkError('/api/me', { credentials: 'include', cache: 'no-store' }).then(async (res) => {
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
    }).catch(() => {
      setCurrentUserRole(null)
    }), [showForbiddenToast])

  const loadCustomRoles = useCallback(() =>
    fetchWithNetworkError('/api/roles?includePermissions=false', { credentials: 'include', cache: 'no-store' }).then(async (res) => {
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          showForbiddenToast(typeof data.error === 'string' ? data.error : undefined)
        }
        return
      }
      setCustomRoles(Array.isArray(data.roles) ? data.roles : [])
    }).catch(() => {
      setCustomRoles([])
    }), [showForbiddenToast])

  const loadOrgUnits = useCallback(() =>
    fetchWithNetworkError('/api/org-structure', { credentials: 'include', cache: 'no-store' }).then(async (res) => {
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          showForbiddenToast(typeof data.error === 'string' ? data.error : undefined)
        }
        return
      }
      const nextUnits: OrgUnitOption[] = Array.isArray(data.flatUnits) ? data.flatUnits : []
      setOrgUnits(nextUnits)
      setInviteOrgUnitId((prev) =>
        prev === 'none' || nextUnits.some((unit) => unit.id === prev && isAssignableOrgUnit(unit)) ? prev : null
      )
    }).catch(() => {
      setOrgUnits([])
    }), [showForbiddenToast])

  const fetchMembers = useCallback(() =>
    fetchWithNetworkError('/api/settings/workspace/members', { credentials: 'include', cache: 'no-store' }).then(async (res) => {
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          showForbiddenToast(typeof data.error === 'string' ? data.error : undefined)
        }
        throw new Error(data.error || "A'zolar ro'yxatini yuklab bo'lmadi")
      }
      setMembers(data.members)
    }).catch((err: unknown) => {
      setLoadError(err instanceof Error ? err.message : "A'zolar ro'yxatini yuklab bo'lmadi")
    }).finally(() => {
      setLoading(false)
    }), [showForbiddenToast])

  const loadMembers = useCallback(() => {
    setLoading(true)
    setError(null)
    setLoadError(null)
    return fetchMembers()
  }, [fetchMembers])

  useEffect(() => {
    void Promise.all([fetchMembers(), loadCurrentUser(), loadCustomRoles(), loadPermissions(), loadOrgUnits()])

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
  }, [fetchMembers, loadCurrentUser, loadCustomRoles, loadMembers, loadOrgUnits, loadPermissions])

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

  const confirmAdminRole = (person: string) =>
    confirmAsync({
      title: 'Admin rolini berish',
      message: `${person} Admin bo'lsinmi? Admin barcha ma'lumotlarni ko'radi, sozlamalar va xodimlarni boshqaradi.`,
      confirmLabel: 'Admin qilish',
      cancelLabel: 'Bekor qilish',
    })

  const handleInvite = async () => {
    const email = inviteEmail.trim()
    if (!email) return
    if (inviteRoleSelection === 'admin' && !(await confirmAdminRole(email))) return
    setInviting(true)
    setError(null)
    setLastInvitedEmail(null)
    try {
      const rolePayload = buildRolePayload(inviteRoleSelection, inviteNewRoleName)
      // Setup havolasi API javobida qaytarilmaydi — u faqat taklif qilingan emailga yuboriladi.
      const { invitation } = await api.request<{ invitation?: { emailSent?: boolean; resent?: boolean } }>('/api/settings/workspace/members', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          email,
          role: rolePayload,
          orgUnitId: selectedInviteOrgUnitId === 'none' ? null : selectedInviteOrgUnitId,
        }),
      })

      setLastInvitedEmail(email)
      // Qayta taklif a'zoning rol va bo'limini formadagisiga almashtiradi — admin buni bilishi kerak
      toast.success(
        invitation?.resent
          ? "Taklif qayta yuborildi, xodimning roli va bo'limi formada tanlanganiga almashtirildi"
          : 'Taklif emailga yuborildi'
      )
      setInviteEmail('')
      setInviteRoleSelection('')
      setInviteNewRoleName('')
      setInviteOrgUnitId(null)
      await Promise.all([loadMembers(), loadCustomRoles()])
    } catch (err) {
      // Email yuborilmasa (502 INVITE_EMAIL_FAILED) server hech narsa saqlamaydi — forma saqlanadi, qayta urinish mumkin.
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
  ): Promise<boolean> => {
    setError(null)
    try {
      await api.request('/api/settings/workspace/members', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ memberId, ...updates }),
      })
      toast.success("A'zo ma'lumotlari saqlandi")
      await Promise.all([loadMembers(), loadCustomRoles()])
      return true
    } catch (err) {
      // Toast: sahifadagi xato qutisi yangi rol oynasi ortida qolib ketadi
      toast.error(err instanceof Error ? err.message : "A'zo ma'lumotlarini saqlab bo'lmadi")
      return false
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
      if (await confirmAdminRole(member.user.name || member.user.email)) {
        await handleUpdateMember(member.id, { role: { type: 'admin' } })
      }
      return
    }

    if (value.startsWith('role:')) {
      const roleId = value.replace('role:', '')
      // Bo'limi bor xodim rol bilan birga boshqa bo'limga ko'chirilmaydi
      const roleName = getMemberOrgUnit(member) ? null : getRoleNameFromSelection(value)
      const departmentId = roleName ? findDepartmentIdForRoleName(roleName) : null
      await handleUpdateMember(member.id, {
        role: { type: 'custom', customRoleId: roleId },
        ...(departmentId ? { orgUnitId: departmentId } : {}),
      })
    }
  }

  const handleRemove = async (member: Member) => {
    const memberName = member.user.name || member.user.email
    const confirmed = await confirmAsync({
      title: "Xodimni olib tashlash",
      message: `${memberName} jamoadan olib tashlansinmi?`,
      confirmLabel: "Olib tashlash",
      cancelLabel: "Bekor qilish",
      variant: "destructive",
    })
    if (!confirmed) return
    setError(null)
    try {
      await api.request(`/api/settings/workspace/members?id=${member.id}`, {
        method: 'DELETE',
        credentials: 'include',
      })
      toast.success(`${memberName} jamoadan olib tashlandi`)
      await loadMembers()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Xodimni olib tashlab bo'lmadi")
    }
  }

  const handleCreateRoleForMember = async () => {
    if (!newRoleDialogMember) return
    const trimmedRoleName = newRoleName.trim()
    if (!trimmedRoleName) {
      toast.error('Yangi rol nomini kiriting')
      return
    }

    setCreatingRoleForMember(true)
    const saved = await handleUpdateMember(newRoleDialogMember.id, {
      role: { type: 'custom', customRoleName: trimmedRoleName },
    })
    setCreatingRoleForMember(false)
    if (saved) {
      setNewRoleDialogMember(null)
      setNewRoleName('')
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
    const orgUnit = getMemberOrgUnit(member)
    if (orgUnit) return getOrgUnitLabel(orgUnit)
    return member.department?.name || "Bo'limsiz"
  }

  // Faol bo'lmagan bo'lim tanlovga chiqmaydi, lekin xodimning hozirgi bo'limi har doim ko'rinadi
  const getMemberOrgUnitOptions = (member: Member) => {
    const current = getMemberOrgUnit(member)
    return current && !assignableOrgUnits.some((unit) => unit.id === current.id)
      ? [current, ...assignableOrgUnits]
      : assignableOrgUnits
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
              <div className="grid gap-4 @4xl/section:grid-cols-[minmax(0,1.3fr)_220px_220px_auto]">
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
                      aria-describedby="invite-new-role-hint"
                    />
                    <p id="invite-new-role-hint" className="text-xs text-neutral-500 dark:text-neutral-400">
                      {NEW_ROLE_ACCESS_HINT}
                    </p>
                  </div>
                )}

                <div className="space-y-1">
                  <Label htmlFor="invite-department">Bo&apos;lim</Label>
                  <Select value={selectedInviteOrgUnitId} onValueChange={setInviteOrgUnitId}>
                    <SelectTrigger id="invite-department">
                      <SelectValue placeholder="Bo'limni tanlang" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Bo&apos;limsiz</SelectItem>
                      {assignableOrgUnits.map((orgUnit) => (
                        <SelectItem key={orgUnit.id} value={orgUnit.id}>
                          {getOrgUnitLabel(orgUnit)}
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
          <div role="alert" className="rounded-lg border border-red-500/20 bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-400">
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
              {loadError && members.length === 0 ? null : (
                <Badge variant="secondary">{members.length} ta a&apos;zo</Badge>
              )}
            </div>
          </CardHeader>
          <CardContent>
          {loadError ? (
            <div
              role="alert"
              className="mb-4 flex flex-col items-start gap-3 rounded-lg border border-red-500/20 bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-400"
            >
              {loadError}
              <Button variant="outline" size="sm" onClick={() => void loadMembers()}>
                Qayta urinish
              </Button>
            </div>
          ) : null}
          {loading ? (
            <div className="flex items-center gap-2 text-neutral-500 dark:text-neutral-400 text-sm py-4">
              <Loader2 className="h-4 w-4 animate-spin" /> A&apos;zolar yuklanmoqda...
            </div>
          ) : loadError && members.length === 0 ? null : (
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
                          </div>
                          <div className="text-sm text-neutral-500 dark:text-neutral-400">{member.user.email}</div>
                        </div>
                      </TableCell>
                      <TableCell className="align-top">
                        <Badge variant={member.role === Role.admin ? 'default' : 'secondary'}>
                          {getMemberRoleName(member)}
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
                              aria-label={`${member.user.name || member.user.email}: rol`}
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
                              {getMemberRoleSelectValue(member) === UNASSIGNED_ROLE_VALUE && (
                                <SelectItem value={UNASSIGNED_ROLE_VALUE} disabled>Rol biriktirilmagan</SelectItem>
                              )}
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
                            value={getMemberOrgUnit(member)?.id ?? 'none'}
                            onValueChange={(value) => { void handleUpdateMember(member.id, { orgUnitId: value === 'none' ? null : value }) }}
                            disabled={!canChangeMemberDepartment(member)}
                          >
                            <SelectTrigger
                              className="h-9 w-[220px]"
                              aria-label={`${member.user.name || member.user.email}: bo'lim`}
                              title={
                                canEditMembers && !canChangeMemberDepartment(member)
                                  ? "O'zingizning bo'limingizni o'zgartira olmaysiz"
                                  : undefined
                              }
                            >
                              <SelectValue placeholder="Bo'lim" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="none">Bo&apos;limsiz</SelectItem>
                              {getMemberOrgUnitOptions(member).map((orgUnit) => (
                                <SelectItem key={orgUnit.id} value={orgUnit.id}>{getOrgUnitLabel(orgUnit)}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>

                          {canRemoveMember(member) && (
                            <Button variant="ghost" size="icon" aria-label={`${member.user.name || member.user.email}: olib tashlash`} className="h-9 w-9 text-neutral-500 dark:text-neutral-400 hover:text-red-600" onClick={() => void handleRemove(member)}>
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
              aria-describedby="member-new-role-hint"
            />
            <p id="member-new-role-hint" className="text-xs text-neutral-500 dark:text-neutral-400">
              {NEW_ROLE_ACCESS_HINT}
            </p>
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
