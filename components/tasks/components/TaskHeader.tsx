/**
 * Task Header Component
 * 
 * Vazifalar sahifasining header qismi
 */

'use client'

import { Search, Plus, MoreHorizontal } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'

interface TaskHeaderProps {
  view: 'day' | 'week'
  setView: (view: 'day' | 'week') => void
  filterText: string
  setFilterText: (text: string) => void
  totalTasks: number
  loading: boolean
  showDone: boolean
  setShowDone: (show: boolean) => void
  onShowCreate: () => void
  onLoadDoneTasks: () => void
}

export function TaskHeader({
  view,
  setView,
  filterText,
  setFilterText,
  totalTasks,
  loading,
  showDone,
  setShowDone,
  onShowCreate,
  onLoadDoneTasks,
}: TaskHeaderProps) {
  return (
    <div className="h-14 border-b border-border flex items-center justify-between px-4 bg-card shrink-0">
      <div className="flex items-center gap-6 h-full">
        <div className="flex items-center h-full gap-4" role="tablist" aria-label="Ko'rinish tanlash">
          <button 
            onClick={() => setView('day')}
            role="tab"
            aria-selected={view === 'day'}
            aria-label="Kunlik ko'rinishga o'tish"
            aria-controls="tasks-content"
            className={cn(
              "h-full px-1 text-sm uppercase transition-all",
              view === 'day' 
                ? "text-foreground font-bold border-b-2 border-blue-600" 
                : "text-muted-foreground font-medium hover:text-foreground"
            )}
          >
            Kunlik
          </button>
          <button 
            onClick={() => setView('week')}
            role="tab"
            aria-selected={view === 'week'}
            aria-label="Haftalik ko'rinishga o'tish"
            aria-controls="tasks-content"
            className={cn(
              "h-full px-1 text-sm uppercase transition-all",
              view === 'week' 
                ? "text-foreground font-bold border-b-2 border-blue-600" 
                : "text-muted-foreground font-medium hover:text-foreground"
            )}
          >
            Haftalik
          </button>
        </div>

        <Separator orientation="vertical" className="h-6" />

        <div className="relative group">
          <Search 
            className="absolute left-0 top-1/2 -translate-y-1/2 text-muted-foreground group-hover:text-foreground transition-colors" 
            size={18}
            aria-hidden="true"
          />
          <input
            type="text"
            placeholder="Filtr"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            aria-label="Vazifalarni qidirish"
            className="pl-7 pr-4 py-1 text-sm bg-transparent border-none focus:outline-none focus:ring-0 placeholder-muted-foreground text-foreground w-64"
          />
        </div>
      </div>

      <div className="flex items-center gap-2">
        <div className="text-xs text-muted-foreground font-medium mr-2" aria-live="polite" aria-atomic="true">
          {loading ? 'Yuklanmoqda...' : `${totalTasks} vazifa`}
        </div>
        <Button
          variant={showDone ? 'secondary' : 'ghost'}
          size="sm"
          className="text-xs"
          onClick={() => {
            setShowDone(!showDone)
            if (!showDone) {
              onLoadDoneTasks()
            }
          }}
          aria-label={showDone ? 'Bajarilgan vazifalarni berkitish' : 'Bajarilgan vazifalarni ko\'rsatish'}
          aria-pressed={showDone}
        >
          {showDone ? 'Bajarilganlarni berkitish' : 'Bajarilganlarni ko\'rsatish'}
        </Button>
        <Button 
          variant="ghost" 
          size="icon" 
          className="text-muted-foreground"
          aria-label="Qo'shimcha amallar"
        >
          <MoreHorizontal size={20} />
        </Button>
        <Button 
          size="sm" 
          className="font-bold uppercase tracking-wide gap-2 bg-blue-600 hover:bg-blue-700 text-white" 
          onClick={onShowCreate}
          aria-label="Yangi vazifa qo'shish"
        >
          <Plus size={16} aria-hidden="true" />
          VAZIFA QO'SHISH
        </Button>
      </div>
    </div>
  )
}
