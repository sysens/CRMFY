'use client'

import { useRef } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { User } from './types'
import { WorkspaceToggle } from './WorkspaceToggle'

interface UserListProps {
  users: User[]
  onDelete: (user: User) => void
  onTogglePayment: (workspaceId: string, currentStatus: boolean) => Promise<void>
}

export function UserList({ users, onDelete, onTogglePayment }: UserListProps) {
  const parentRef = useRef<HTMLDivElement>(null)

  // Virtualization - faqat ko'rinayotgan userlarni render qiladi
  const virtualizer = useVirtualizer({
    count: users.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 72, // Har bir row balandligi (px)
    overscan: 5, // 5 ta qo'shimcha row render qilish (smooth scroll uchun)
  })

  if (users.length === 0) {
    return (
      <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
        <div className="px-6 py-12 text-center">
          <div className="text-muted-foreground">Hech qanday foydalanuvchi topilmadi</div>
        </div>
      </div>
    )
  }

  return (
    <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
      <div 
        ref={parentRef}
        className="overflow-auto"
        style={{ maxHeight: '600px' }}
      >
        <table className="min-w-full divide-y divide-border">
          <thead className="bg-muted/50 sticky top-0 z-10">
            <tr>
              <th scope="col" className="px-6 py-4 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                Foydalanuvchi
              </th>
              <th scope="col" className="px-6 py-4 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                Email
              </th>
              <th scope="col" className="px-6 py-4 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                Workspace
              </th>
              <th scope="col" className="px-6 py-4 text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                Amallar
              </th>
            </tr>
          </thead>
          <tbody className="bg-card divide-y divide-border">
            <tr style={{ height: `${virtualizer.getTotalSize()}px` }}>
              <td colSpan={4} style={{ position: 'relative' }}>
                {virtualizer.getVirtualItems().map(virtualRow => {
                  const user = users[virtualRow.index]
                  return (
                    <div
                      key={user.id}
                      style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        width: '100%',
                        height: `${virtualRow.size}px`,
                        transform: `translateY(${virtualRow.start}px)`,
                      }}
                    >
                      <table className="w-full">
                        <tbody>
                          <tr className="hover:bg-muted/50 transition-colors">
                            <td className="px-6 py-4 whitespace-nowrap" style={{ width: '25%' }}>
                              <div className="flex items-center gap-3">
                                <div className="w-9 h-9 rounded-full bg-primary/10 flex items-center justify-center">
                                  <span className="text-sm font-semibold text-primary">
                                    {(user.name || user.email)[0].toUpperCase()}
                                  </span>
                                </div>
                                <div>
                                  <div className="text-sm font-medium text-foreground">{user.name || 'Ismsiz'}</div>
                                  <div className="text-xs text-muted-foreground/60">ID: {user.id.substring(0, 8)}...</div>
                                </div>
                              </div>
                            </td>
                            <td className="px-6 py-4 whitespace-nowrap text-sm text-muted-foreground" style={{ width: '25%' }}>
                              {user.email}
                            </td>
                            <td className="px-6 py-4" style={{ width: '35%' }}>
                              <WorkspaceToggle user={user} onToggle={onTogglePayment} />
                            </td>
                            <td className="px-6 py-4 whitespace-nowrap text-right" style={{ width: '15%' }}>
                              <button
                                onClick={() => onDelete(user)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-destructive hover:bg-destructive/10 transition-colors"
                              >
                                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                </svg>
                                O'chirish
                              </button>
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  )
                })}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  )
}
