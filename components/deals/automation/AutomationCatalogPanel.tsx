"use client"

import { Search, Zap } from "lucide-react"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { cn } from "@/lib/utils"
import type { AutomationCatalogGroup, AutomationCatalogGroupKey, AutomationCatalogItem } from "./types"

interface AutomationCatalogPanelProps {
  groups: AutomationCatalogGroup[]
  items: AutomationCatalogItem[]
  activeGroup: AutomationCatalogGroupKey
  searchQuery: string
  onGroupChange: (group: AutomationCatalogGroupKey) => void
  onSearchChange: (query: string) => void
  onSelectItem: (item: AutomationCatalogItem) => void
}

export function AutomationCatalogPanel({
  activeGroup,
  groups,
  items,
  onGroupChange,
  onSearchChange,
  onSelectItem,
  searchQuery,
}: AutomationCatalogPanelProps) {
  const normalizedSearch = searchQuery.trim().toLowerCase()
  // Qidiruv barcha guruhlar bo‘yicha: robot qaysi guruhda turganini bilish shart emas
  const filteredItems = items.filter((item) =>
    normalizedSearch
      ? item.title.toLowerCase().includes(normalizedSearch) || item.description.toLowerCase().includes(normalizedSearch)
      : item.groupKey === activeGroup
  )

  return (
    <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,2fr)_minmax(0,3fr)] overflow-hidden md:grid-cols-[minmax(280px,340px)_1fr] md:grid-rows-1 border-t border-border bg-neutral-200/20 dark:bg-neutral-800/20">
      <ScrollArea className="h-full min-h-0 border-b border-border md:border-b-0 md:border-r bg-neutral-50/90 dark:bg-neutral-950/90">
        <div className="space-y-2 p-3">
          {groups.map((group) => (
            <Button
              key={group.key}
              type="button"
              variant="ghost"
              className={cn(
                "h-auto w-full items-start justify-start whitespace-normal rounded-xl px-3 py-3 text-left",
                !normalizedSearch && activeGroup === group.key && "bg-primary/10 text-primary hover:bg-primary/15"
              )}
              onClick={() => {
                onGroupChange(group.key)
                onSearchChange("")
              }}
            >
              <span className="block min-w-0 overflow-hidden">
                <span className="block whitespace-normal text-sm font-semibold leading-5">{group.title}</span>
                <span className="line-clamp-2 block text-xs text-neutral-500 dark:text-neutral-400">{group.description}</span>
              </span>
            </Button>
          ))}
        </div>
      </ScrollArea>

      <div className="flex min-h-0 flex-col">
        <div className="border-b border-border bg-neutral-50/80 dark:bg-neutral-950/80 p-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-neutral-500 dark:text-neutral-400" />
            <Input
              value={searchQuery}
              onChange={(event) => onSearchChange(event.target.value)}
              placeholder="Robot yoki trigger qidirish"
              aria-label="Robot yoki trigger qidirish"
              className="pl-9"
            />
          </div>
        </div>
        <ScrollArea className="h-full min-h-0 flex-1">
          <div className="grid gap-3 p-4 md:grid-cols-2">
            {filteredItems.map((item) => (
              <button
                key={item.id}
                type="button"
                className="rounded-xl border border-border bg-neutral-50 dark:bg-neutral-900 p-4 text-left shadow-sm transition hover:border-primary/40 hover:bg-primary/5"
                onClick={() => onSelectItem(item)}
              >
                <div className="mb-2 flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                      <Zap className="size-4" />
                    </span>
                    <span className="font-semibold text-neutral-950 dark:text-neutral-50">{item.title}</span>
                  </div>
                  <div className="flex items-center gap-1">
                    {item.badge === "works" ? (
                      <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-600 dark:text-emerald-400">
                        ishlaydi
                      </span>
                    ) : null}
                    <span className="rounded-full bg-neutral-200 dark:bg-neutral-800 px-2 py-0.5 text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                      {item.kind === "trigger" ? "Trigger" : "Robot"}
                    </span>
                  </div>
                </div>
                <p className="text-sm leading-5 text-neutral-500 dark:text-neutral-400">{item.description}</p>
              </button>
            ))}
            {filteredItems.length === 0 ? (
              <div className="col-span-full rounded-xl border border-dashed border-border bg-neutral-50 dark:bg-neutral-950 p-8 text-center text-sm text-neutral-500 dark:text-neutral-400">
                {normalizedSearch ? "Qidiruvga mos robot topilmadi." : "Bu guruhda robot yo‘q."}
              </div>
            ) : null}
          </div>
        </ScrollArea>
      </div>
    </div>
  )
}
