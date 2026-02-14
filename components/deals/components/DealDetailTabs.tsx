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
  return (
    <div className="flex items-center px-6 border-b border-border" role="tablist">
      <button
        role="tab"
        aria-selected={activeTab === 'info'}
        aria-controls="tab-panel-info"
        onClick={() => onTabChange('info')}
        className={cn(
          'px-4 py-3 text-sm font-medium border-b-2 transition-colors',
          activeTab === 'info'
            ? 'border-primary text-primary'
            : 'border-transparent text-muted-foreground hover:text-foreground'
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
          'px-4 py-3 text-sm font-medium border-b-2 transition-colors flex items-center gap-2',
          activeTab === 'notes'
            ? 'border-primary text-primary'
            : 'border-transparent text-muted-foreground hover:text-foreground'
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
          'px-4 py-3 text-sm font-medium border-b-2 transition-colors flex items-center gap-2',
          activeTab === 'timeline'
            ? 'border-primary text-primary'
            : 'border-transparent text-muted-foreground hover:text-foreground'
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
          'px-4 py-3 text-sm font-medium border-b-2 transition-colors flex items-center gap-2',
          activeTab === 'tasks'
            ? 'border-primary text-primary'
            : 'border-transparent text-muted-foreground hover:text-foreground'
        )}
      >
        <ListTodo size={14} aria-hidden="true" />
        {LABEL_TASKS}
      </button>
    </div>
  )
}
