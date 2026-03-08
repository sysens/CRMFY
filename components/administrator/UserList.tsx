'use client'

import { Trash2 } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { User } from './types'
import { WorkspaceToggle } from './WorkspaceToggle'

interface UserListProps {
  users: User[]
  onDelete: (user: User) => void
  onTogglePayment: (workspaceId: string, currentStatus: boolean) => Promise<void>
}

export function UserList({ users, onDelete, onTogglePayment }: UserListProps) {
  if (users.length === 0) {
    return (
      <Card className="border-border/70 bg-card/95">
        <CardHeader>
          <CardTitle>Kompaniyalar</CardTitle>
        </CardHeader>
        <CardContent className="py-12 text-center text-sm text-muted-foreground">
          Hech qanday foydalanuvchi topilmadi
        </CardContent>
      </Card>
    )
  }

  return (
    <Card className="border-border/70 bg-card/95">
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle>Kompaniyalar</CardTitle>
        <Badge variant="secondary">{users.length} ta kompaniya</Badge>
      </CardHeader>
      <CardContent>
        <ScrollArea className="h-[600px] rounded-xl border border-border/70">
          <Table>
            <TableHeader className="sticky top-0 z-10 bg-card/95 backdrop-blur">
              <TableRow>
                <TableHead>Foydalanuvchi</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Workspace</TableHead>
                <TableHead className="text-right">Amallar</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {users.map((user) => (
                <TableRow key={user.id}>
                  <TableCell className="align-top">
                    <div className="space-y-1">
                      <div className="font-medium text-foreground">{user.name || 'Ismsiz'}</div>
                      <div className="text-xs text-muted-foreground">ID: {user.id.slice(0, 8)}...</div>
                    </div>
                  </TableCell>
                  <TableCell className="align-top text-muted-foreground">{user.email}</TableCell>
                  <TableCell className="align-top">
                    <WorkspaceToggle user={user} onToggle={onTogglePayment} />
                  </TableCell>
                  <TableCell className="text-right align-top">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="text-destructive hover:text-destructive"
                      onClick={() => onDelete(user)}
                    >
                      <Trash2 className="mr-2 h-4 w-4" />
                      O&apos;chirish
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </ScrollArea>
      </CardContent>
    </Card>
  )
}
