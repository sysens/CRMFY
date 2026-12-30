'use client'

import { useMemo } from 'react'
import { Building2, Mail, Trash2, Users } from 'lucide-react'

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatUzDate } from '@/lib/shared/uz-date'
import { User, WorkspaceSummary } from './types'

interface UserListProps {
  workspaces: WorkspaceSummary[]
  users: User[]
  onDelete: (user: User) => void
  onTogglePayment: (workspaceId: string, currentStatus: boolean) => Promise<void>
}

interface WorkspaceGroup extends WorkspaceSummary {
  users: User[]
}

function getUserInitials(user: User): string {
  const source = user.name?.trim() || user.email
  const parts = source.split(/\s+/).filter(Boolean)

  if (parts.length >= 2) {
    return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase()
  }

  return source.slice(0, 2).toUpperCase()
}

function formatCreatedAt(value: string): string {
  return formatUzDate(value, { year: true })
}

export function UserList({ workspaces, users, onDelete, onTogglePayment }: UserListProps) {
  const workspaceGroups = useMemo<WorkspaceGroup[]>(() => {
    const grouped = new Map<string, WorkspaceGroup>(
      workspaces.map((workspace) => [workspace.id, { ...workspace, users: [] }])
    )

    for (const user of users) {
      for (const membership of user.memberships) {
        grouped.get(membership.workspace.id)?.users.push(user)
      }
    }

    return Array.from(grouped.values())
      .map((group) => ({
        ...group,
        users: [...group.users].sort((left, right) => {
          const leftLabel = (left.name?.trim() || left.email).toLowerCase()
          const rightLabel = (right.name?.trim() || right.email).toLowerCase()
          return leftLabel.localeCompare(rightLabel)
        }),
      }))
      .sort((left, right) => left.name.localeCompare(right.name))
  }, [users, workspaces])

  const usersWithoutWorkspace = users.filter((user) => !user.isAdmin && user.memberships.length === 0)

  if (workspaceGroups.length === 0 && usersWithoutWorkspace.length === 0) {
    return (
      <Card className="border-border/70 bg-neutral-50/85 dark:bg-neutral-900/65">
        <CardHeader>
          <CardTitle>Kompaniyalar</CardTitle>
        </CardHeader>
        <CardContent className="py-12 text-center text-sm text-neutral-500 dark:text-neutral-400">
          Hech qanday kompaniya topilmadi
        </CardContent>
      </Card>
    )
  }

  return (
    <Card className="border-border/70 bg-neutral-50/85 dark:bg-neutral-900/65">
      <CardHeader className="flex flex-row items-center justify-between">
        <div className="space-y-1">
          <CardTitle>Kompaniyalar</CardTitle>
          <CardDescription>
            Pro va Trial — faqat to&apos;lov belgisi. Trial muddati tugasa ham kompaniyaning kirishi cheklanmaydi.
          </CardDescription>
        </div>
        <Badge variant="secondary" className="shrink-0">{workspaceGroups.length} ta workspace</Badge>
      </CardHeader>
      <CardContent>
        <ScrollArea className="h-[600px] rounded-xl border border-border/70">
          <Accordion type="multiple" className="divide-y divide-border/70">
            {workspaceGroups.map((workspace) => (
              <AccordionItem key={workspace.id} value={workspace.id} className="border-b-0">
                {/* Pro/Trial tugmasi trigger'dan tashqarida: button ichida button bo'lmaydi */}
                <div className="flex items-center gap-3 pr-4">
                  <div className="min-w-0 flex-1">
                    <AccordionTrigger className="min-w-0 px-4 py-3 hover:no-underline">
                      <div className="flex min-w-0 flex-1 items-center justify-between gap-4">
                        <div className="flex min-w-0 items-center gap-3">
                          <div className="rounded-lg border border-border/70 bg-neutral-200/30 dark:bg-neutral-800/30 p-2">
                            <Building2 className="h-4 w-4 text-neutral-500 dark:text-neutral-400" />
                          </div>
                          <div className="min-w-0 text-left">
                            <div className="truncate text-sm font-medium text-neutral-950 dark:text-neutral-50">
                              {workspace.name}
                            </div>
                            <div className="mt-1 flex items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
                              <span className="inline-flex items-center gap-1">
                                <Users className="h-3.5 w-3.5" />
                                {workspace.users.length} foydalanuvchi
                              </span>
                              {!workspace.isPaid && workspace.trialEndsAt ? (
                                <span>Trial: {formatCreatedAt(workspace.trialEndsAt)}</span>
                              ) : null}
                            </div>
                          </div>
                        </div>
                        <Badge variant={workspace.isPaid ? 'default' : 'secondary'} className="shrink-0">
                          {workspace.isPaid ? 'Pro' : 'Trial'}
                        </Badge>
                      </div>
                    </AccordionTrigger>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label={`${workspace.name}: ${workspace.isPaid ? 'Trial qilish' : 'Pro qilish'}`}
                    onClick={() => void onTogglePayment(workspace.id, workspace.isPaid)}
                  >
                    {workspace.isPaid ? 'Trial qilish' : 'Pro qilish'}
                  </Button>
                </div>
                <AccordionContent className="px-4 pb-4">
                  <div className="overflow-hidden rounded-lg border border-border/70">
                    <Table>
                      <TableHeader>
                        <TableRow className="hover:bg-transparent">
                          <TableHead>Foydalanuvchi</TableHead>
                          <TableHead>Email</TableHead>
                          <TableHead>Sana</TableHead>
                          <TableHead className="text-right">Amallar</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {workspace.users.length === 0 ? (
                          <TableRow className="hover:bg-transparent">
                            <TableCell colSpan={4} className="py-6 text-center text-neutral-500 dark:text-neutral-400">
                              Bu kompaniyada foydalanuvchi qolmagan
                            </TableCell>
                          </TableRow>
                        ) : null}
                        {workspace.users.map((user) => (
                          <TableRow key={`${workspace.id}-${user.id}`}>
                            <TableCell>
                              <div className="flex items-center gap-3">
                                <Avatar className="h-8 w-8">
                                  <AvatarFallback className="text-xs">
                                    {getUserInitials(user)}
                                  </AvatarFallback>
                                </Avatar>
                                <div className="min-w-0">
                                  <div className="truncate font-medium text-neutral-950 dark:text-neutral-50">
                                    {user.name || 'Ismsiz'}
                                  </div>
                                  <div className="text-xs text-neutral-500 dark:text-neutral-400">
                                    ID: {user.id.slice(0, 8)}...
                                  </div>
                                </div>
                              </div>
                            </TableCell>
                            <TableCell className="text-neutral-500 dark:text-neutral-400">
                              <div className="inline-flex items-center gap-2">
                                <Mail className="h-3.5 w-3.5" />
                                <span>{user.email}</span>
                              </div>
                            </TableCell>
                            <TableCell className="text-neutral-500 dark:text-neutral-400">
                              {formatCreatedAt(user.createdAt)}
                            </TableCell>
                            <TableCell className="text-right">
                              {user.isAdmin ? (
                                <Badge variant="outline">Platforma administratori</Badge>
                              ) : (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  className="text-destructive hover:text-destructive"
                                  onClick={() => onDelete(user)}
                                  aria-label={`${user.name || user.email} foydalanuvchisini o'chirish`}
                                >
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              )}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </ScrollArea>
        {usersWithoutWorkspace.length > 0 ? (
          <div className="mt-6">
            <h3 className="text-sm font-medium text-neutral-950 dark:text-neutral-50">
              Kompaniyasi yo&apos;q foydalanuvchilar ({usersWithoutWorkspace.length})
            </h3>
            <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
              Hisobi saqlangan, lekin hech qaysi kompaniyaga a&apos;zo emas. Qayta ulash uchun yuqoridagi formada shu
              email bilan yangi kompaniya yarating.
            </p>
            <ul className="mt-3 divide-y divide-border/70 rounded-lg border border-border/70">
              {usersWithoutWorkspace.map((user) => (
                <li key={user.id} className="flex items-center justify-between gap-4 px-4 py-2 text-sm">
                  <span className="truncate text-neutral-950 dark:text-neutral-50">{user.name || 'Ismsiz'}</span>
                  <span className="truncate text-neutral-500 dark:text-neutral-400">{user.email}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}
