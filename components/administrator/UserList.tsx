'use client'

import { useMemo } from 'react'
import { Building2, Mail, Trash2, Users } from 'lucide-react'

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { User } from './types'

interface UserListProps {
  users: User[]
  onDelete: (user: User) => void
  onTogglePayment: (workspaceId: string, currentStatus: boolean) => Promise<void>
}

interface WorkspaceGroup {
  id: string
  name: string
  isPaid: boolean
  trialEndsAt: string | null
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
  return new Intl.DateTimeFormat('uz-UZ', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(value))
}

export function UserList({ users, onDelete, onTogglePayment }: UserListProps) {
  const workspaceGroups = useMemo<WorkspaceGroup[]>(() => {
    const grouped = new Map<string, WorkspaceGroup>()

    for (const user of users) {
      for (const membership of user.memberships) {
        const { workspace } = membership
        const existing = grouped.get(workspace.id)

        if (existing) {
          existing.users.push(user)
          continue
        }

        grouped.set(workspace.id, {
          id: workspace.id,
          name: workspace.name,
          isPaid: workspace.isPaid,
          trialEndsAt: workspace.trialEndsAt,
          users: [user],
        })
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
  }, [users])

  if (users.length === 0) {
    return (
      <Card className="border-border/70 bg-neutral-50/85 dark:bg-neutral-900/65">
        <CardHeader>
          <CardTitle>Kompaniyalar</CardTitle>
        </CardHeader>
        <CardContent className="py-12 text-center text-sm text-neutral-500 dark:text-neutral-400">
          Hech qanday foydalanuvchi topilmadi
        </CardContent>
      </Card>
    )
  }

  return (
    <Card className="border-border/70 bg-neutral-50/85 dark:bg-neutral-900/65">
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle>Kompaniyalar</CardTitle>
        <Badge variant="secondary">{workspaceGroups.length} ta workspace</Badge>
      </CardHeader>
      <CardContent>
        <ScrollArea className="h-[600px] rounded-xl border border-border/70">
          <Accordion type="multiple" className="divide-y divide-border/70">
            {workspaceGroups.map((workspace) => (
              <AccordionItem key={workspace.id} value={workspace.id} className="border-b-0">
                <AccordionTrigger className="px-4 py-3 hover:no-underline">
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
                          {workspace.trialEndsAt ? (
                            <span>Trial: {formatCreatedAt(workspace.trialEndsAt)}</span>
                          ) : null}
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Badge variant={workspace.isPaid ? 'default' : 'secondary'}>
                        {workspace.isPaid ? 'Pro' : 'Trial'}
                      </Badge>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={(event) => {
                          event.preventDefault()
                          event.stopPropagation()
                          void onTogglePayment(workspace.id, workspace.isPaid)
                        }}
                      >
                        {workspace.isPaid ? 'Trial qilish' : 'Pro qilish'}
                      </Button>
                    </div>
                  </div>
                </AccordionTrigger>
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
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="text-destructive hover:text-destructive"
                                onClick={() => onDelete(user)}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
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
      </CardContent>
    </Card>
  )
}
