'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Loader2, UserPlus, Trash, Shield, ShieldAlert } from 'lucide-react'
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
import { api } from '@/lib/client/api'
import { Role, type WorkspaceRole } from '@/lib/shared/workspace-role'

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
}

interface Branch {
  id: string
  name: string
}

interface Department {
  id: string
  name: string
  branchId: string
}

const NEW_ROLE_VALUE = '__new_role__'
const UNASSIGNED_ROLE_VALUE = '__unassigned_role__'
const LEGACY_RESERVED_ROLE_NAMES = new Set(['agent', 'manager', 'member', 'custom'])

const MembersSettings = () => {
  const { confirmAsync } = useConfirmDialog()
  const [members, setMembers] = useState<Member[]>([])
  const [customRoles, setCustomRoles] = useState<CustomRole[]>([])
  const [branches, setBranches] = useState<Branch[]>([])
  const [departments, setDepartments] = useState<Department[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [currentUserRole, setCurrentUserRole] = useState<WorkspaceRole | null>(null)
  const [membersPermissions, setMembersPermissions] = useState<Record<string, boolean>>({})
  const [workspaceHasBranches, setWorkspaceHasBranches] = useState(true)

  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteRoleSelection, setInviteRoleSelection] = useState<string>('admin')
  const [inviteNewRoleName, setInviteNewRoleName] = useState('')
  const [inviteBranchId, setInviteBranchId] = useState<string | 'none'>('none')
  const [inviteDeptId, setInviteDeptId] = useState<string | 'none'>('none')
  const [inviting, setInviting] = useState(false)
  const [lastInviteLink, setLastInviteLink] = useState<string | null>(null)
  const [newRoleDialogMember, setNewRoleDialogMember] = useState<Member | null>(null)
  const [newRoleName, setNewRoleName] = useState('')
  const [creatingRoleForMember, setCreatingRoleForMember] = useState(false)

  const inviteBranchIdRef = useRef(inviteBranchId)
  useEffect(() => {
    inviteBranchIdRef.current = inviteBranchId
  }, [inviteBranchId])

  const selectableCustomRoles = useMemo(
    () =>
      customRoles.filter((r) => {
        const normalizedName = r.name.trim().toLowerCase()
        return normalizedName !== 'admin' && !LEGACY_RESERVED_ROLE_NAMES.has(normalizedName)
      }),
    [customRoles]
  )

  const showForbiddenToast = useCallback((message?: string) => {
    toast.warning(message || "Sizda bu amalni bajarish huquqi yo'q")
  }, [])

  const canViewMembers = !!membersPermissions.view || currentUserRole === Role.admin
  const canCreateMembers = !!membersPermissions.create || currentUserRole === Role.admin
  const canEditMembers = !!membersPermissions.edit || currentUserRole === Role.admin
  const canDeleteMembers = !!membersPermissions.delete || currentUserRole === Role.admin

  const loadPermissions = useCallback(async () => {
    try {
      const res = await fetch('/api/me/permissions', { credentials: 'include', cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          showForbiddenToast(typeof data.error === 'string' ? data.error : undefined)
        }
        setMembersPermissions({})
        return
      }
      setMembersPermissions(data.permissions?.members || {})
    } catch {
      setMembersPermissions({})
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
      if (typeof data.workspace?.hasBranches === 'boolean') {
        setWorkspaceHasBranches(data.workspace.hasBranches)
      }
      if (data.membership?.role) {
        setCurrentUserRole(data.membership.role as WorkspaceRole)
      }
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

  const loadBranches = useCallback(async () => {
    if (!workspaceHasBranches) return
    try {
      const bRes = await fetch('/api/branches', { credentials: 'include', cache: 'no-store' })
      const bData = await bRes.json().catch(() => ({}))
      if (!bRes.ok) {
        if (bRes.status === 401 || bRes.status === 403) {
          showForbiddenToast(typeof bData.error === 'string' ? bData.error : undefined)
        }
        return
      }
      if (bData.branches) setBranches(bData.branches)
    } catch {
      setBranches([])
    }
  }, [showForbiddenToast, workspaceHasBranches])

  const fetchDeptsForBranch = useCallback(async (branchId: string) => {
    if (!workspaceHasBranches || branchId === 'none') {
      setDepartments([])
      return
    }
    try {
      const res = await fetch(`/api/departments?branchId=${branchId}`, { credentials: 'include', cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          showForbiddenToast(typeof data.error === 'string' ? data.error : undefined)
        }
        return
      }
      if (data.departments) setDepartments(data.departments)
    } catch {
      setDepartments([])
    }
  }, [showForbiddenToast, workspaceHasBranches])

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
    void Promise.all([loadMembers(), loadCurrentUser(), loadCustomRoles(), loadPermissions()])

    const handleUpdate = () => {
      void loadCurrentUser()
      void loadPermissions()
      if (workspaceHasBranches) {
        void loadBranches()
      }
      void loadCustomRoles()
      if (inviteBranchIdRef.current !== 'none') {
        void fetchDeptsForBranch(inviteBranchIdRef.current)
      }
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
  }, [fetchDeptsForBranch, loadBranches, loadCurrentUser, loadCustomRoles, loadMembers, loadPermissions, workspaceHasBranches])

  useEffect(() => {
    if (workspaceHasBranches) {
      void loadBranches()
      return
    }

    setBranches([])
    setDepartments([])
    setInviteBranchId('none')
    setInviteDeptId('none')
  }, [loadBranches, workspaceHasBranches])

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
    if (!inviteEmail.trim()) return
    setInviting(true)
    setError(null)
    setLastInviteLink(null)
    try {
      const rolePayload = buildRolePayload(inviteRoleSelection, inviteNewRoleName)
      const data = await api.request<{ setupLink?: string }>('/api/settings/workspace/members', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          email: inviteEmail.trim(),
          role: rolePayload,
          branchId: workspaceHasBranches ? (inviteBranchId === 'none' ? null : inviteBranchId) : null,
          departmentId: workspaceHasBranches ? (inviteDeptId === 'none' ? null : inviteDeptId) : null,
        }),
      })

      if (data.setupLink) {
        setLastInviteLink(data.setupLink)
      }

      setInviteEmail('')
      setInviteRoleSelection('admin')
      setInviteNewRoleName('')
      await Promise.all([loadMembers(), loadCustomRoles()])
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to invite member')
    } finally {
      setInviting(false)
    }
  }

  const handleUpdateMember = async (
    memberId: string,
    updates: {
      role?: { type: 'admin' } | { type: 'custom'; customRoleId?: string; customRoleName?: string }
      branchId?: string | null
      departmentId?: string | null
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
      await handleUpdateMember(member.id, { role: { type: 'admin' } })
      return
    }

    if (value.startsWith('role:')) {
      const roleId = value.replace('role:', '')
      await handleUpdateMember(member.id, { role: { type: 'custom', customRoleId: roleId } })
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
          <Card className="border-border/70 bg-muted/20 shadow-none">
            <CardHeader className="pb-4">
              <CardTitle className="text-base">Yangi a&apos;zo taklif qilish</CardTitle>
              <CardDescription>Email, rol va kerak bo&apos;lsa filialni biriktirib taklif yuboring.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 xl:grid-cols-[minmax(0,1.3fr)_220px_220px_176px_auto]">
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
                  <Select value={inviteRoleSelection} onValueChange={setInviteRoleSelection}>
                    <SelectTrigger id="invite-role">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="admin">Admin</SelectItem>
                      {selectableCustomRoles.map((r) => (
                        <SelectItem key={r.id} value={`role:${r.id}`}>
                          {r.name}
                        </SelectItem>
                      ))}
                      <SelectItem value={NEW_ROLE_VALUE}>+ Yangi rol yaratish</SelectItem>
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

                {workspaceHasBranches && (
                  <div className="space-y-1">
                  <Label>Filial</Label>
                  <Select value={inviteBranchId} onValueChange={(v) => { setInviteBranchId(v); void fetchDeptsForBranch(v); setInviteDeptId('none') }}>
                    <SelectTrigger>
                      <SelectValue placeholder="Filialni tanlang" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Tanlanmagan</SelectItem>
                      {branches.map((b) => (
                        <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  </div>
                )}

                {workspaceHasBranches && (
                  <div className="space-y-1">
                  <Label>Bo&apos;lim</Label>
                  <Select value={inviteDeptId} onValueChange={setInviteDeptId} disabled={inviteBranchId === 'none'}>
                    <SelectTrigger>
                      <SelectValue placeholder="Bo'limni tanlang" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Tanlanmagan</SelectItem>
                      {departments.map((d) => (
                        <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  </div>
                )}

                <div className="flex items-end">
                  <Button onClick={() => void handleInvite()} disabled={inviting || !inviteEmail.trim()} className="w-full gap-2 sm:w-auto">
                    {inviting ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
                    Taklif qilish
                  </Button>
                </div>
              </div>

              {lastInviteLink && (
                <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 p-4">
                <div className="flex flex-col gap-2">
                  <p className="text-sm text-emerald-800 dark:text-emerald-400 font-medium">Foydalanuvchi muvaffaqiyatli taklif qilindi!</p>
                  <p className="text-xs text-emerald-600 dark:text-emerald-500">Agar email bormasa, ushbu havolani foydalanuvchiga yuboring:</p>
                  <div className="flex gap-2">
                    <Input readOnly value={lastInviteLink} className="h-8 text-xs" />
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8"
                      onClick={() => {
                        navigator.clipboard.writeText(lastInviteLink)
                        toast.success('Havola nusxalandi')
                      }}
                    >
                      Nusxalash
                    </Button>
                  </div>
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

        <Card className="border-border/70 bg-card/95 shadow-none">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <CardTitle className="text-base">Ish maydoni a&apos;zolari</CardTitle>
                <CardDescription>Rollar, filiallar va kirish darajasini shu yerdan boshqaring.</CardDescription>
              </div>
              <Badge variant="secondary">{members.length} ta a&apos;zo</Badge>
            </div>
          </CardHeader>
          <CardContent>
          {loading ? (
            <div className="flex items-center gap-2 text-muted-foreground text-sm py-4">
              <Loader2 className="h-4 w-4 animate-spin" /> A&apos;zolar yuklanmoqda...
            </div>
          ) : (
            <div className="overflow-hidden rounded-lg border border-border/70">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Foydalanuvchi</TableHead>
                    <TableHead>Rol</TableHead>
                    {workspaceHasBranches ? <TableHead>Filial / Bo&apos;lim</TableHead> : null}
                    <TableHead className="w-[360px] text-right">Amallar</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {members.map((member) => (
                    <TableRow key={member.id}>
                      <TableCell className="align-top">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-foreground">{member.user.name || 'Nomsiz foydalanuvchi'}</span>
                            {getRoleIcon(member.role)}
                            <Badge variant="outline" className="font-normal">
                              {getMemberRoleName(member)}
                            </Badge>
                          </div>
                          <div className="text-sm text-muted-foreground">{member.user.email}</div>
                        </div>
                      </TableCell>
                      <TableCell className="align-top">
                        <Badge variant={member.role === Role.admin ? 'default' : 'secondary'}>
                          {member.role === Role.admin ? 'Admin' : 'Custom'}
                        </Badge>
                      </TableCell>
                      {workspaceHasBranches ? (
                        <TableCell className="align-top">
                          <div className="flex flex-wrap gap-2">
                            <Badge variant="secondary">{member.branch?.name || 'Filial tanlanmagan'}</Badge>
                            <Badge variant="outline">{member.department?.name || "Bo'lim tanlanmagan"}</Badge>
                          </div>
                        </TableCell>
                      ) : null}
                      <TableCell className="align-top">
                        <div className="flex flex-wrap justify-end gap-2">
                          <Select
                            value={getMemberRoleSelectValue(member)}
                            onValueChange={(v) => { void handleRoleChange(member, v) }}
                            disabled={!canEditMembers}
                          >
                            <SelectTrigger className="h-9 w-[220px]">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="admin">Admin</SelectItem>
                              <SelectItem value={UNASSIGNED_ROLE_VALUE}>Rol biriktirilmagan</SelectItem>
                              {selectableCustomRoles.map((r) => (
                                <SelectItem key={r.id} value={`role:${r.id}`}>
                                  {r.name}
                                </SelectItem>
                              ))}
                              <SelectItem value={NEW_ROLE_VALUE}>+ Yangi rol yaratish</SelectItem>
                            </SelectContent>
                          </Select>

                          {workspaceHasBranches && (
                            <Select
                              value={member.branchId || 'none'}
                              onValueChange={(v) => { void handleUpdateMember(member.id, { branchId: v === 'none' ? null : v, departmentId: null }) }}
                              disabled={!canEditMembers}
                            >
                              <SelectTrigger className="h-9 w-[180px]">
                                <SelectValue placeholder="Filial" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="none">Filial yo&apos;q</SelectItem>
                                {branches.map((b) => (
                                  <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          )}

                          {canDeleteMembers && (
                            <Button variant="ghost" size="icon" className="h-9 w-9 text-muted-foreground hover:text-red-600" onClick={() => void handleRemove(member.id)}>
                              <Trash className="h-4 w-4" />
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}

                  {members.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={workspaceHasBranches ? 4 : 3} className="h-24 text-center text-sm text-muted-foreground italic">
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
