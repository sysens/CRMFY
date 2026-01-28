'use client'

import { User } from './types'

interface WorkspaceToggleProps {
  user: User
  onToggle: (workspaceId: string, currentStatus: boolean) => Promise<void>
}

export function WorkspaceToggle({ user, onToggle }: WorkspaceToggleProps) {
  if (user.memberships.length === 0) {
    return <span className="text-xs text-muted-foreground italic">Workspace yo'q</span>
  }

  return (
    <div className="space-y-1.5">
      {user.memberships.map(m => (
        <div key={m.workspace.id} className="flex items-center gap-2 flex-wrap">
          <span className="text-sm text-foreground/80">{m.workspace.name}</span>
          <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${
            m.workspace.isPaid 
              ? 'bg-emerald-500/10 text-emerald-500' 
              : 'bg-amber-500/10 text-amber-500'
          }`}>
            {m.workspace.isPaid ? 'Pro' : 'Trial'}
          </span>
          <button
            onClick={() => onToggle(m.workspace.id, m.workspace.isPaid)}
            className="text-xs text-primary hover:text-primary/80 hover:underline"
          >
            {m.workspace.isPaid ? 'Trial qilish' : 'Pro qilish'}
          </button>
        </div>
      ))}
    </div>
  )
}
