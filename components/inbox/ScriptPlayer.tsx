'use client'

import { useState, useEffect, useCallback } from 'react'
import { BookOpen, ChevronRight, ChevronDown, X, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { ScrollArea } from '@/components/ui/scroll-area'
import { cn } from '@/lib/utils'

interface ScriptOption {
  label: string
  nextNodeId?: string
}

interface ScriptNode {
  id: string
  parentId: string | null
  type: string
  title: string
  content: string
  order: number
  options?: ScriptOption[] | null
}

interface SalesScript {
  id: string
  name: string
  description?: string | null
  nodes: ScriptNode[]
}

interface ScriptPlayerProps {
  onClose: () => void
}

const TYPE_COLORS: Record<string, string> = {
  question: 'bg-orange-500/10 text-orange-500',
  instruction: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  objection_handler: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
  close: 'bg-orange-500/10 text-orange-500',
}

const TYPE_LABELS: Record<string, string> = {
  question: 'Savol',
  instruction: "Ko'rsatma",
  objection_handler: "E'tiroz javob",
  close: 'Yopish',
}

/** Oldingisi o'chirilgan qadam ham boshlanish hisoblanadi: eski skriptlar bo'sh ochilmasin */
function findFirstNodeId(nodes: ScriptNode[]): string | null {
  const ids = new Set(nodes.map(n => n.id))
  const roots = nodes.filter(n => !n.parentId || !ids.has(n.parentId)).sort((a, b) => a.order - b.order)
  return roots[0]?.id ?? null
}

export function ScriptPlayer({ onClose }: ScriptPlayerProps) {
  const [scripts, setScripts] = useState<SalesScript[]>([])
  const [activeScript, setActiveScript] = useState<SalesScript | null>(null)
  const [currentNodeId, setCurrentNodeId] = useState<string | null>(null)
  const [history, setHistory] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)

  useEffect(() => {
    fetch('/api/sales-scripts?activeOnly=true')
      .then(r => {
        if (!r.ok) throw new Error(`sales-scripts ${r.status}`)
        return r.json()
      })
      .then(data => {
        setScripts(data.scripts || [])
        setLoading(false)
      })
      .catch(() => {
        setLoadFailed(true)
        setLoading(false)
      })
  }, [])

  const startScript = useCallback((script: SalesScript) => {
    setActiveScript(script)
    setCurrentNodeId(findFirstNodeId(script.nodes))
    setHistory([])
  }, [])

  const goToNode = useCallback((nodeId: string) => {
    setHistory(prev => [...prev, currentNodeId!])
    setCurrentNodeId(nodeId)
  }, [currentNodeId])

  const goBack = useCallback(() => {
    const prev = history[history.length - 1]
    if (prev) {
      setHistory(h => h.slice(0, -1))
      setCurrentNodeId(prev)
    }
  }, [history])

  const reset = useCallback(() => {
    if (!activeScript) return
    setCurrentNodeId(findFirstNodeId(activeScript.nodes))
    setHistory([])
  }, [activeScript])

  const currentNode = activeScript?.nodes.find(n => n.id === currentNodeId)//?? null
  const options = Array.isArray(currentNode?.options) ? currentNode.options : []
  // Variant orqali ochiladigan qadam ikkinchi marta ko'rsatilmaydi
  const childNodes = (activeScript?.nodes ?? [])
    .filter(n => currentNode && n.parentId === currentNode.id && !options.some(opt => opt.nextNodeId === n.id))
    .sort((a, b) => a.order - b.order)

  // Script selection screen
  if (!activeScript) {
    return (
      <div className="flex h-full flex-col border-l border-border bg-neutral-50 dark:bg-neutral-950">
        <div className="flex h-11 items-center justify-between border-b border-border px-3">
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-primary" />
            <span className="text-xs font-semibold">Skriptlar</span>
          </div>
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={onClose} aria-label="Yopish">
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
        <ScrollArea className="flex-1">
          <div className="p-3 space-y-2">
            {loading ? (
              <p className="text-xs text-neutral-500 dark:text-neutral-400 text-center py-6">Yuklanmoqda...</p>
            ) : loadFailed ? (
              <p role="alert" className="text-xs text-red-500 text-center py-6">Skriptlarni yuklab bo'lmadi</p>
            ) : scripts.length === 0 ? (
              <p className="text-xs text-neutral-500 dark:text-neutral-400 text-center py-6">Skriptlar yo'q</p>
            ) : (
              scripts.filter(s => s.nodes.length > 0).map(script => (
                <button
                  key={script.id}
                  onClick={() => startScript(script)}
                  className="w-full rounded-lg border border-border p-3 text-left transition-colors hover:bg-neutral-200 dark:hover:bg-neutral-800"
                >
                  <p className="text-sm font-medium">{script.name}</p>
                  {script.description && (
                    <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400 line-clamp-2">{script.description}</p>
                  )}
                  <Badge variant="secondary" className="mt-2 text-[10px]">
                    {script.nodes.length} qadam
                  </Badge>
                </button>
              ))
            )}
          </div>
        </ScrollArea>
      </div>
    )
  }

  // Active script player
  return (
    <div className="flex h-full flex-col border-l border-border bg-neutral-50 dark:bg-neutral-950">
      <div className="flex h-11 items-center justify-between border-b border-border px-3">
        <div className="flex items-center gap-2 min-w-0">
          <BookOpen className="h-4 w-4 shrink-0 text-primary" />
          <span className="text-xs font-semibold truncate">{activeScript.name}</span>
        </div>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={reset} title="Boshidan boshlash">
            <RotateCcw className="h-3.5 w-3.5" />
          </Button>
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => { setActiveScript(null); setCurrentNodeId(null) }} aria-label="Skriptni yopish">
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      <ScrollArea className="flex-1">
        <div className="p-3 space-y-3">
          {currentNode && (
            <>
              {/* Node type badge */}
              <div className={cn('inline-flex items-center gap-1 rounded-md px-2 py-1 text-[10px] font-semibold uppercase tracking-wider', TYPE_COLORS[currentNode.type] || 'bg-neutral-200 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400')}>
                {TYPE_LABELS[currentNode.type] || currentNode.type}
              </div>

              {/* Node title */}
              <h3 className="text-sm font-semibold">{currentNode.title}</h3>

              {/* Node content */}
              <div className="rounded-lg bg-neutral-200/50 dark:bg-neutral-800/50 p-3 text-xs leading-relaxed whitespace-pre-wrap">
                {currentNode.content}
              </div>

              {/* Options / next steps */}
              {options.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">Variantlar:</p>
                  {options.map((opt, i) => (
                    <button
                      key={i}
                      disabled={!activeScript.nodes.some(n => n.id === opt.nextNodeId)}
                      onClick={() => opt.nextNodeId && goToNode(opt.nextNodeId)}
                      className="flex w-full items-center gap-2 rounded-md border border-border p-2.5 text-left text-xs transition-colors hover:bg-neutral-200 disabled:pointer-events-none disabled:opacity-60 dark:bg-neutral-800"
                    >
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-primary" />
                      <span>{opt.label}</span>
                    </button>
                  ))}
                </div>
              )}

              {/* Auto-navigate to child nodes */}
              {childNodes.length > 0 && (
                <div className="space-y-1.5">
                  {childNodes.map(child => (
                    <button
                      key={child.id}
                      onClick={() => goToNode(child.id)}
                      className="flex w-full items-center gap-2 rounded-md border border-border p-2.5 text-left text-xs transition-colors hover:bg-neutral-200 dark:hover:bg-neutral-800"
                    >
                      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-neutral-500 dark:text-neutral-400" />
                      <span>{child.title}</span>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </ScrollArea>

      {/* Navigation footer */}
      <div className="flex items-center justify-between border-t border-border px-3 py-2">
        <Button
          variant="ghost"
          size="sm"
          className="h-7 text-xs"
          onClick={goBack}
          disabled={history.length === 0}
        >
          ← Orqaga
        </Button>
        <span className="text-[10px] text-neutral-500 dark:text-neutral-400">
          {history.length + 1} / {activeScript.nodes.length}
        </span>
      </div>
    </div>
  )
}
