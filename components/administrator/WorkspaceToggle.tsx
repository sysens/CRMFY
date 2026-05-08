'use client'

import { Building2 } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { User } from './types'

interface WorkspaceToggleProps {
  user: User
  onToggle: (workspaceId: string, currentStatus: boolean) => Promise<void>
}

export function WorkspaceToggle({ user, onToggle }: WorkspaceToggleProps) {
  if (user.memberships.length === 0) {
    return <span className="text-xs italic text-neutral-500 dark:text-neutral-400">Workspace yo&apos;q</span>
  }

  return (
    <div className="space-y-2">
      {user.memberships.map((membership) => (
        <div
          key={membership.workspace.id}
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 bg-neutral-200/20 dark:bg-neutral-800/20 px-3 py-2"
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-neutral-500 dark:text-neutral-400" />
              <span className="truncate text-sm font-medium text-neutral-950 dark:text-neutral-50">
                {membership.workspace.name}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Badge
              variant={membership.workspace.isPaid ? 'default' : 'secondary'}
              className="rounded-full"
            >
              {membership.workspace.isPaid ? 'Pro' : 'Trial'}
            </Badge>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void onToggle(membership.workspace.id, membership.workspace.isPaid)}
            >
              {membership.workspace.isPaid ? 'Trial qilish' : 'Pro qilish'}
            </Button>
          </div>
        </div>
      ))}
    </div>
  )
}
