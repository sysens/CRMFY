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
} from "lucide-react"
import { useHotkeys } from "react-hotkeys-hook"
import {
  Dialog,
  DialogContent,
} from "@/components/ui/dialog"
import { formatCurrencyValue } from "@/lib/currency"

import { LucideIcon } from "lucide-react"

interface NavigationResult {
  id: string
  title: string
  link: string
}

interface LeadResult {
  id: string
  title?: string
  name?: string
}

interface ContactResult {
  id: string
  name: string
  email?: string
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
  tasks?: unknown[]
}

export function CommandPalette() {
  const [open, setOpen] = React.useState(false)
  const [query, setQuery] = React.useState("")
  const [results, setResults] = React.useState<SearchResults | null>(null)
  const [loading, setLoading] = React.useState(false)
  const router = useRouter()

  useHotkeys("ctrl+k, cmd+k", (e) => {
    e.preventDefault()
    setOpen((prev) => !prev)
  })

  React.useEffect(() => {
    if (!query || query.length < 2) {
      setResults(null)
      return
    }

    const timer = setTimeout(async () => {
      setLoading(true)
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`)
        const data = await res.json()
        setResults(data.results)
      } catch (error) {
        console.error("Search error:", error)
      } finally {
        setLoading(false)
      }
    }, 300)

    return () => clearTimeout(timer)
  }, [query])

  const onSelect = (link: string) => {
    setOpen(false)
    router.push(link)
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="p-0 overflow-hidden max-w-2xl bg-neutral-50 border-slate-200">
        <div className="flex items-center border-b border-slate-100 px-3">
          <Search className="h-4 w-4 text-slate-400 mr-2" />
          <input
            autoFocus
            className="flex h-12 w-full bg-transparent py-3 text-sm outline-none placeholder:text-slate-400"
            placeholder="Qidirish... (Ctrl+K)"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        
        <div className="max-h-[400px] overflow-y-auto p-2 scrollbar-thin">
          {!query && (
            <div className="p-2">
              <p className="text-[10px] font-medium text-slate-400 uppercase tracking-wider mb-2 px-2">Tezkor o'tish</p>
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

          {loading && <div className="p-4 text-center text-sm text-slate-500">Yuklanmoqda...</div>}

          {results && (
            <div className="space-y-4 p-2">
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
                    title={item.title || item.name || 'Nomsiz'} 
                    onClick={() => onSelect(`/leads?id=${item.id}`)} 
                  />
                ))}
              </ResultGroup>
            )}

            {(results.contacts?.length ?? 0) > 0 && (
              <ResultGroup label="Mijozlar">
                {results.contacts?.map((item: ContactResult) => (
                  <ResultItem 
                    key={item.id} 
                    icon={Users} 
                    title={item.name} 
                    subtitle={item.email}
                    onClick={() => onSelect(`/contacts?id=${item.id}`)} 
                  />
                ))}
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
              
              {(!results.contacts?.length && !results.deals?.length && !results.tasks?.length && !results.leads?.length && !results.navigation?.length) && (
                <div className="p-4 text-center text-sm text-slate-500">Hech narsa topilmadi</div>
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
      onClick={onClick}
      className="flex items-center px-3 py-2 rounded-md hover:bg-slate-50 text-sm text-slate-600 transition-colors w-full text-left group"
    >
      <Icon className="mr-3 h-4 w-4 text-neutral-500 dark:text-neutral-400 group-hover:text-orange-500" />
      {label}
    </button>
  )
}

function ResultGroup({ label, children }: { label: string, children: React.ReactNode }) {
  return (
    <div>
      <p className="text-[10px] font-medium text-slate-400 uppercase tracking-wider mb-2 px-2">{label}</p>
      <div className="space-y-1">{children}</div>
    </div>
  )
}

function ResultItem({ icon: Icon, title, subtitle, onClick }: { icon: LucideIcon, title: string, subtitle?: string, onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="flex items-center w-full px-3 py-2 rounded-md hover:bg-slate-50 text-sm transition-colors text-left group"
    >
      <div className="h-8 w-8 rounded bg-slate-100 flex items-center justify-center mr-3 group-hover:bg-neutral-50 group-hover:shadow-sm">
        <Icon className="h-4 w-4 text-slate-500" />
      </div>
      <div className="flex-1 min-w-0">
        <p className="font-medium text-slate-700 truncate">{title}</p>
        {subtitle && <p className="text-xs text-slate-400 truncate">{subtitle}</p>}
      </div>
    </button>
  )
}
