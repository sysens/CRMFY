/**
 * Deal Detail Tabs Component
 * 
 * Bitim detallari modal tab navigation
 */

'use client'

import { FileText, History, ListTodo } from 'lucide-react'
import { StackingTabs } from '@/components/ui/stacking-tabs'
import type { DealDetailTab } from '../types'
import { LABEL_INFO, LABEL_NOTES, LABEL_TIMELINE, LABEL_TASKS } from '../constants'

interface DealDetailTabsProps {
  activeTab: DealDetailTab
  onTabChange: (tab: DealDetailTab) => void
}

export function DealDetailTabs({ activeTab, onTabChange }: DealDetailTabsProps) {
  return (
    <div className="border-b border-neutral-200/70 px-6 py-4 dark:border-neutral-800/80">
      <StackingTabs<DealDetailTab>
        activeValue={activeTab}
        onValueChange={onTabChange}
        items={[
          { value: 'info', label: LABEL_INFO },
          { value: 'notes', label: LABEL_NOTES, icon: <FileText size={14} aria-hidden="true" /> },
          { value: 'timeline', label: LABEL_TIMELINE, icon: <History size={14} aria-hidden="true" /> },
          { value: 'tasks', label: LABEL_TASKS, icon: <ListTodo size={14} aria-hidden="true" /> },
        ]}
      />
    </div>
  )
}
