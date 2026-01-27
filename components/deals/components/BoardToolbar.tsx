'use client'

import React from 'react'
import { Search, Download, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { useRouter } from 'next/navigation'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'
import {
  LABEL_INCOMING_DEALS,
  LABEL_SELECT_PIPELINE,
  LABEL_EXPORT,
  LABEL_NEW_DEAL,
  MESSAGE_NO_PIPELINE,
  TEXT_PIPELINE_DEFAULT,
  TEXT_SHOW_CLOSED,
  TEXT_HIDE_CLOSED,
  PLACEHOLDER_SEARCH,
} from '../constants'

interface Pipeline {
  id: string
  name: string
}

interface BoardToolbarProps {
  pipelines: Pipeline[]
  activePipelineId: string | null
  setActivePipelineId: (id: string) => void
  searchQuery: string
  setSearchQuery: (query: string) => void
  showClosedDeals: boolean
  setShowClosedDeals: (show: boolean) => void
  isUnsortedPanelOpen: boolean
  setIsUnsortedPanelOpen: (open: boolean) => void
  onCreateDeal: () => void
}

export function BoardToolbar({
  pipelines,
  activePipelineId,
  setActivePipelineId,
  searchQuery,
  setSearchQuery,
  showClosedDeals,
  setShowClosedDeals,
  isUnsortedPanelOpen,
  setIsUnsortedPanelOpen,
  onCreateDeal,
}: BoardToolbarProps) {
  const router = useRouter()

  const currentPipelineName = pipelines.find(p => p.id === activePipelineId)?.name || TEXT_PIPELINE_DEFAULT

  const handleCreateDeal = () => {
    if (!activePipelineId) {
      toast.error(MESSAGE_NO_PIPELINE)
      return
    }
    onCreateDeal()
  }

  return (
    <div className="h-14 border-b border-border flex items-center justify-between px-4 bg-card">
      <div className="flex items-center gap-4">
        <h2 className="font-bold text-foreground uppercase tracking-tight text-lg whitespace-nowrap">
          {currentPipelineName}
        </h2>
        <Separator orientation="vertical" className="h-6" />
        <div className="relative flex items-center max-w-sm w-full">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={16} />
          <Input
            type="text"
            placeholder={PLACEHOLDER_SEARCH}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9 h-9 bg-muted/50 border-border focus-visible:ring-primary text-xs"
          />
        </div>
      </div>
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          className={cn(
            "text-xs font-bold transition-all",
            showClosedDeals 
              ? "bg-primary text-primary-foreground border-primary" 
              : "text-muted-foreground"
          )}
          onClick={() => setShowClosedDeals(!showClosedDeals)}
        >
          {showClosedDeals ? TEXT_HIDE_CLOSED : TEXT_SHOW_CLOSED}
        </Button>
        <Button 
          variant="outline" 
          size="sm" 
          className={cn(
            "text-primary border-primary/20 hover:bg-primary/10 relative font-bold transition-all",
            isUnsortedPanelOpen && "bg-primary/10 border-primary"
          )}
          onClick={() => setIsUnsortedPanelOpen(!isUnsortedPanelOpen)}
        >
          {LABEL_INCOMING_DEALS}
        </Button>
        {pipelines.length > 1 && (
          <Select value={activePipelineId || ''} onValueChange={setActivePipelineId}>
            <SelectTrigger className="h-8 w-[180px] text-xs border-border bg-card">
              <SelectValue placeholder={LABEL_SELECT_PIPELINE} />
            </SelectTrigger>
            <SelectContent className="bg-card border-border">
              {pipelines.map(p => (
                <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <Button
          variant="outline"
          size="sm"
          className="text-muted-foreground border-border hover:bg-muted"
          onClick={() => router.push('/api/deals/export')}
        >
          <Download size={16} className="mr-1" /> {LABEL_EXPORT}
        </Button>
        <Button 
          size="sm" 
          className="font-bold uppercase tracking-wide bg-primary hover:bg-primary/90 text-primary-foreground" 
          onClick={handleCreateDeal}
        >
          <Plus size={16} className="mr-1" /> {LABEL_NEW_DEAL}
        </Button>
      </div>
    </div>
  )
}
