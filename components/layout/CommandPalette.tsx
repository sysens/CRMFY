"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import {
  Search,
  Users,
  Briefcase,
  LayoutDashboard,
  Settings,
  Mail,
  Zap,
  CheckCircle2,
} from "lucide-react"
import { useHotkeys } from "react-hotkeys-hook"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { moveSearchFocus } from "@/lib/client/search-result-keys"
import { formatCurrencyValue } from "@/lib/currency"
import { formatUzDate } from "@/lib/shared/uz-date"

import { LucideIcon } from "lucide-react"

interface NavigationResult {
  id: string
  title: string
  link: string
}

interface LeadResult {
  id: string
  title: string | null
  name: string | null
  phone: string | null
  email: string | null
}

interface ContactResult {
  id: string
  name: string | null
  phone: string | null
  email: string | null
}

interface TaskResult {
  id: string
  title: string
  dueAt: string | null
}

interface DealResult {
  id: string
  title: string
  valueCents: number
  currency: string
}

interface SearchResults {
  navigation?: NavigationResult[]
  leads?: LeadResult[]
  contacts?: ContactResult[]
  deals?: DealResult[]
  tasks?: TaskResult[]
}

export function CommandPalette() {
  const [open, setOpen] = React.useState(false)
  const [query, setQuery] = React.useState("")
  const [results, setResults] = React.useState<SearchResults | null>(null)
  const [loading, setLoading] = React.useState(false)
  const [failed, setFailed] = React.useState(false)
  const resultsRef = React.useRef<HTMLDivElement>(null)
  const router = useRouter()

  const changeQuery = (next: string) => {
    const searches = next.length >= 2
    setQuery(next)
    setFailed(false)
    // Javob kelguncha ro'yxatda oldingi so'rov natijasi turadi: Enter uni ochib yubormasin
    setLoading(searches)
    if (!searches) setResults(null)
  }

  const changeOpen = (next: boolean) => {
    setOpen(next)
    if (!next) changeQuery("")
  }

  useHotkeys("ctrl+k, meta+k", (e) => {
    e.preventDefault()
    changeOpen(!open)
  }, { enableOnFormTags: true })

  React.useEffect(() => {
    if (query.length < 2) return

    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`, { signal: controller.signal })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const data = await res.json()
        if (controller.signal.aborted) return
        setResults(data.results)
      } catch (error) {
        if (controller.signal.aborted) return
        console.error("Search error:", error)
        setResults(null)
        setFailed(true)
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }, 300)

    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [query])

  const onSelect = (link: string) => {
    changeOpen(false)
    router.push(link)
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      {/* Telefonda Ctrl+K ham, tepadagi qidiruv maydoni ham yo'q */}
      <DialogTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Qidirish"
          className="size-9 rounded-xl border border-border/60 bg-neutral-50 shadow-sm backdrop-blur-xl hover:bg-neutral-200 md:hidden dark:bg-neutral-900/55 dark:hover:bg-neutral-800/80"
        >
          <Search className="h-4 w-4" />
        </Button>
      </DialogTrigger>
      <DialogContent
        className="p-0 overflow-hidden max-w-2xl"
        onKeyDown={(e) => {
          if (!loading) moveSearchFocus(e)
        }}
      >
        <DialogTitle className="sr-only">Qidirish</DialogTitle>
        <div className="flex items-center border-b border-border/60 pl-3 pr-12">
          <Search className="h-4 w-4 text-neutral-500 mr-2" />
          <input
            autoFocus
            className="flex h-12 w-full bg-transparent py-3 text-sm outline-none placeholder:text-neutral-500"
            aria-label="Qidirish"
            placeholder="Qidirish... (Ctrl+K)"
            value={query}
            onChange={(e) => changeQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !loading) resultsRef.current?.querySelector("button")?.click()
            }}
          />
        </div>
        
        <div className="max-h-100 overflow-y-auto p-2 scrollbar-thin">
          {!query && (
            <div className="p-2">
              <p className="text-[10px] font-medium text-neutral-500 uppercase tracking-wider mb-2 px-2">Tezkor o'tish</p>
              <div className="grid grid-cols-2 gap-1">
                <NavItem icon={LayoutDashboard} label="Ish stoli" onClick={() => onSelect("/dashboard")} />
                <NavItem icon={Briefcase} label="Bitimlar" onClick={() => onSelect("/deals")} />
                <NavItem icon={Users} label="Mijozlar" onClick={() => onSelect("/contacts")} />
                <NavItem icon={Mail} label="Xabarlar" onClick={() => onSelect("/inbox")} />
                <NavItem icon={Zap} label="Lidlar" onClick={() => onSelect("/leads")} />
                <NavItem icon={Settings} label="Sozlamalar" onClick={() => onSelect("/settings")} />
              </div>
            </div>
          )}

          {loading && <div className="p-4 text-center text-sm text-neutral-500">Yuklanmoqda...</div>}
          {failed && (
            <div role="alert" className="p-4 text-center text-sm text-neutral-500">
              Qidiruvda xatolik. Birozdan keyin qayta urinib ko&apos;ring.
            </div>
          )}

          {results && (
            <div ref={resultsRef} className="space-y-4 p-2">
            {(results.navigation?.length ?? 0) > 0 && (
              <ResultGroup label="Sahifalar">
                {results.navigation?.map((item: NavigationResult) => (
                  <ResultItem 
                    key={item.id} 
                    icon={LayoutDashboard} 
                    title={item.title} 
                    onClick={() => onSelect(item.link)} 
                  />
                ))}
              </ResultGroup>
            )}
            
            {(results.leads?.length ?? 0) > 0 && (
              <ResultGroup label="Lidlar">
                {results.leads?.map((item: LeadResult) => (
                  <ResultItem 
                    key={item.id} 
                    icon={Zap} 
                    title={item.title || item.name || item.phone || item.email || 'Nomsiz'}
                    onClick={() => onSelect(`/leads?id=${item.id}`)} 
                  />
                ))}
              </ResultGroup>
            )}

            {(results.contacts?.length ?? 0) > 0 && (
              <ResultGroup label="Mijozlar">
                {results.contacts?.map((item: ContactResult) => {
                  const [title, subtitle] = [item.name, item.phone, item.email].filter((value) => !!value)
                  return (
                    <ResultItem
                      key={item.id}
                      icon={Users}
                      title={title || "Nomsiz mijoz"}
                      subtitle={subtitle ?? undefined}
                      onClick={() => onSelect(`/contacts/${item.id}`)}
                    />
                  )
                })}
              </ResultGroup>
            )}

            {(results.deals?.length ?? 0) > 0 && (
              <ResultGroup label="Bitimlar">
                {results.deals?.map((item: DealResult) => (
                  <ResultItem 
                    key={item.id} 
                    icon={Briefcase} 
                    title={item.title} 
                    subtitle={formatCurrencyValue(item.valueCents / 100, item.currency, {
                      locale: "uz-UZ",
                      minimumFractionDigits: 0,
                    })}
                    onClick={() => onSelect(`/deals?id=${item.id}`)} 
                  />
                ))}
              </ResultGroup>
            )}

            {(results.tasks?.length ?? 0) > 0 && (
              <ResultGroup label="Vazifalar">
                {results.tasks?.map((item: TaskResult) => (
                  <ResultItem
                    key={item.id}
                    icon={CheckCircle2}
                    title={item.title}
                    subtitle={item.dueAt ? formatUzDate(item.dueAt, { year: true }) : undefined}
                    onClick={() => onSelect(`/tasks?id=${item.id}`)}
                  />
                ))}
              </ResultGroup>
            )}

              {(!results.contacts?.length && !results.deals?.length && !results.tasks?.length && !results.leads?.length && !results.navigation?.length) && (
                <div className="p-4 text-center text-sm text-neutral-500">Hech narsa topilmadi</div>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

function NavItem({ icon: Icon, label, onClick }: { icon: LucideIcon, label: string, onClick: () => void }) {
  return (
    <button
      data-search-result
      onClick={onClick}
      className="flex items-center px-3 py-2 rounded-md outline-none hover:bg-neutral-200/60 focus-visible:bg-neutral-200 dark:hover:bg-neutral-800 dark:focus-visible:bg-neutral-800 text-sm transition-colors w-full text-left group"
    >
      <Icon className="mr-3 h-4 w-4 text-neutral-500 dark:text-neutral-400 group-hover:text-primary" />
      {label}
    </button>
  )
}

function ResultGroup({ label, children }: { label: string, children: React.ReactNode }) {
  return (
    <div>
      <p className="text-[10px] font-medium text-neutral-500 uppercase tracking-wider mb-2 px-2">{label}</p>
      <div className="space-y-1">{children}</div>
    </div>
  )
}

function ResultItem({ icon: Icon, title, subtitle, onClick }: { icon: LucideIcon, title: string, subtitle?: string, onClick: () => void }) {
  return (
    <button
      data-search-result
      onClick={onClick}
      className="flex items-center w-full px-3 py-2 rounded-md outline-none hover:bg-neutral-200/60 focus-visible:bg-neutral-200 dark:hover:bg-neutral-800 dark:focus-visible:bg-neutral-800 text-sm transition-colors text-left group"
    >
      <div className="h-8 w-8 rounded bg-neutral-200/60 dark:bg-neutral-800 flex items-center justify-center mr-3">
        <Icon className="h-4 w-4 text-neutral-500" />
      </div>
      <div className="flex-1 min-w-0">
        <p className="font-medium truncate">{title}</p>
        {subtitle && <p className="text-xs text-neutral-500 truncate">{subtitle}</p>}
      </div>
    </button>
  )
}
