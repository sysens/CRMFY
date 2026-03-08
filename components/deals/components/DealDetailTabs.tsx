/**
 * Deal Detail Tabs Component
 * 
 * Bitim detallari modal tab navigation
 */

'use client'

import { FileText, History, ListTodo } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { DealDetailTab } from '../types'
import { LABEL_INFO, LABEL_NOTES, LABEL_TIMELINE, LABEL_TASKS } from '../constants'

interface DealDetailTabsProps {
  activeTab: DealDetailTab
  onTabChange: (tab: DealDetailTab) => void
}

export function DealDetailTabs({ activeTab, onTabChange }: DealDetailTabsProps) {
  const tabBaseClassName =
    'inline-flex h-10 items-center justify-center gap-2 rounded-xl px-4 text-sm font-medium transition-colors'

  return (
    <div className="border-b border-border/60 px-6 py-4" role="tablist">
      <div className="inline-flex rounded-2xl bg-muted/60 p-1">
      <button
        role="tab"
        aria-selected={activeTab === 'info'}
        aria-controls="tab-panel-info"
        onClick={() => onTabChange('info')}
        className={cn(
          tabBaseClassName,
          activeTab === 'info'
            ? 'bg-background text-foreground shadow-sm'
            : 'text-muted-foreground hover:text-foreground'
        )}
      >
        {LABEL_INFO}
      </button>
      <button
        role="tab"
        aria-selected={activeTab === 'notes'}
        aria-controls="tab-panel-notes"
        onClick={() => onTabChange('notes')}
        className={cn(
          tabBaseClassName,
          activeTab === 'notes'
            ? 'bg-background text-foreground shadow-sm'
            : 'text-muted-foreground hover:text-foreground'
        )}
      >
        <FileText size={14} aria-hidden="true" />
        {LABEL_NOTES}
      </button>
      <button
        role="tab"
        aria-selected={activeTab === 'timeline'}
        aria-controls="tab-panel-timeline"
        onClick={() => onTabChange('timeline')}
        className={cn(
          tabBaseClassName,
          activeTab === 'timeline'
            ? 'bg-background text-foreground shadow-sm'
            : 'text-muted-foreground hover:text-foreground'
        )}
      >
        <History size={14} aria-hidden="true" />
        {LABEL_TIMELINE}
      </button>
      <button
        role="tab"
        aria-selected={activeTab === 'tasks'}
        aria-controls="tab-panel-tasks"
        onClick={() => onTabChange('tasks')}
        className={cn(
          tabBaseClassName,
          activeTab === 'tasks'
            ? 'bg-background text-foreground shadow-sm'
            : 'text-muted-foreground hover:text-foreground'
        )}
      >
        <ListTodo size={14} aria-hidden="true" />
        {LABEL_TASKS}
      </button>
      </div>
    </div>
  )
}
