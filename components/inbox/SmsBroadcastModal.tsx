"use client"

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { MessageSquareText, Search, Users } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Textarea } from "@/components/ui/textarea"
import { Badge } from "@/components/ui/badge"
import { Switch } from "@/components/ui/switch"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { useConfirmDialog } from "@/components/ui/confirm-dialog"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"
import type { Template } from "@/lib/types/inbox"
import { cn } from "@/lib/utils"

type SmsContact = {
  id: string
  name: string | null
  phone: string | null
  identities?: Array<{ phone: string | null }>
}

type SmsContactOption = {
  id: string
  name: string | null
  phone: string
}

type SmsSendResponse = {
  queuedCount?: number
  error?: string
}

const PAGE_SIZE = 50
// app/api/contacts/sms/route.ts dagi chegara bilan bir xil
const MAX_SMS_LENGTH = 1000

const readJsonSafe = async (res: Response) => {
  const text = await res.text()
  if (!text) return {}
  try {
    return JSON.parse(text)
  } catch {
    return {}
  }
}

interface SmsBroadcastModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  templates: Template[]
  isAdmin: boolean
}

export function SmsBroadcastModal({
  open,
  onOpenChange,
  templates,
  isAdmin,
}: SmsBroadcastModalProps) {
  const { confirmAsync } = useConfirmDialog()
  const [query, setQuery] = useState("")
  const [contacts, setContacts] = useState<SmsContactOption[]>([])
  const [totalContacts, setTotalContacts] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(false)
  const [sendToAll, setSendToAll] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [message, setMessage] = useState("")
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Sekin kelgan eski javob yangi qidiruv natijasini bosib ketmasin
  const requestIdRef = useRef(0)
  // Xatodan keyin o'sha SMS qayta yuborilsa id o'zgarmaydi — server uni ikkinchi marta yubormaydi.
  const broadcastRef = useRef<{ content: string; id: string } | null>(null)

  const selectedCount = selectedIds.size
  const messageLength = message.trim().length
  const isTooLong = messageLength > MAX_SMS_LENGTH

  const [prevOpen, setPrevOpen] = useState(open)
  if (open !== prevOpen) {
    setPrevOpen(open)
    if (!open) {
      setQuery("")
      setContacts([])
      setTotalContacts(0)
      setPage(1)
      setSelectedIds(new Set())
      setSendToAll(false)
      setMessage("")
      setError(null)
    }
  }

  // Yopilgandan keyin kelgan javob tozalangan ro'yxatni qayta to'ldirmasin
  useLayoutEffect(() => {
    if (!open) requestIdRef.current += 1
  }, [open])

  const fetchContacts = useCallback(async (search: string, nextPage = 1) => {
    const requestId = ++requestIdRef.current
    setLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams()
      if (search.trim()) params.set("q", search.trim())
      params.set("hasPhone", "true")
      params.set("limit", String(PAGE_SIZE))
      params.set("page", String(nextPage))
      const res = await fetch(`/api/contacts/search?${params.toString()}`, {
        credentials: "include",
        cache: "no-store",
      })
      const body = await readJsonSafe(res)
      if (requestId !== requestIdRef.current) return
      if (!res.ok) {
        throw new Error("Kontaktlarni yuklashda xatolik")
      }
      const rawContacts = (body.contacts || []) as SmsContact[]
      const nextContacts = rawContacts
        .map((contact) => {
          const fallbackPhone =
            contact.phone ||
            contact.identities?.find((identity) => Boolean(identity.phone))?.phone ||
            null
          if (!fallbackPhone) return null
          return {
            id: contact.id,
            name: contact.name,
            phone: fallbackPhone,
          }
        })
        .filter((item): item is SmsContactOption => Boolean(item))
      setContacts((prev) => {
        if (nextPage === 1) return nextContacts
        // Sahifalar orasida yangi kontakt qo'shilsa, oxirgi qator ikkinchi marta keladi
        const shown = new Set(prev.map((contact) => contact.id))
        return [...prev, ...nextContacts.filter((contact) => !shown.has(contact.id))]
      })
      setTotalContacts(body.total ?? nextContacts.length)
      setPage(nextPage)
    } catch {
      if (requestId !== requestIdRef.current) return
      if (nextPage === 1) {
        setContacts([])
        setTotalContacts(0)
      }
      setError("Kontaktlarni yuklashda xatolik")
    } finally {
      if (requestId === requestIdRef.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!open) return
    if (searchTimerRef.current) {
      clearTimeout(searchTimerRef.current)
    }
    searchTimerRef.current = setTimeout(() => {
      void fetchContacts(query)
    }, 350)
    return () => {
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current)
    }
  }, [open, query, fetchContacts])

  const toggleSelect = (contactId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(contactId)) {
        next.delete(contactId)
      } else {
        next.add(contactId)
      }
      return next
    })
  }

  const selectAllVisible = () => {
    setSelectedIds((prev) => new Set([...prev, ...contacts.map((c) => c.id)]))
  }

  const clearSelection = () => {
    setSelectedIds(new Set())
  }

  const handleSend = async () => {
    if (!message.trim()) {
      setError("SMS matni bo'sh bo'lishi mumkin emas")
      return
    }

    if (!sendToAll && selectedIds.size === 0) {
      setError("Kamida bitta kontakt tanlang")
      return
    }

    if (sendToAll) {
      const confirmed = await confirmAsync({
        title: "Barchaga SMS yuborish",
        message: "Barcha telefon raqamli kontaktlarga SMS yuborilsinmi?",
        confirmLabel: "Yuborish",
        cancelLabel: "Bekor qilish",
        variant: "destructive",
      })
      if (!confirmed) return
    }

    setSending(true)
    setError(null)
    try {
      const payload = {
        sendToAll: sendToAll || undefined,
        contactIds: sendToAll ? undefined : Array.from(selectedIds),
        text: message.trim(),
      }
      const content = JSON.stringify(payload)
      if (broadcastRef.current?.content !== content) {
        broadcastRef.current = {
          content,
          id:
            typeof crypto.randomUUID === "function"
              ? crypto.randomUUID()
              : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
        }
      }
      const res = await fetchWithCsrf("/api/contacts/sms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, broadcastId: broadcastRef.current.id }),
      })
      const body = (await readJsonSafe(res)) as SmsSendResponse
      if (!res.ok) {
        throw new Error(body.error || "SMS yuborishda xatolik")
      }
      broadcastRef.current = null
      toast.success(
        `${body.queuedCount ?? 0} ta raqamga SMS yuborilmoqda. Tugagach, natijasi bildirishnomada chiqadi.`
      )
      setMessage("")
      setSelectedIds(new Set())
      setSendToAll(false)
      onOpenChange(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : "SMS yuborishda xatolik")
    } finally {
      setSending(false)
    }
  }

  const templateOptions = useMemo(
    () => templates.map((template) => ({ id: template.id, name: template.name, body: template.body })),
    [templates]
  )

  if (!isAdmin) return null

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <MessageSquareText className="h-5 w-5 text-primary" />
            SMS yuborish
          </DialogTitle>
          <DialogDescription>
            Telefon raqami bor kontaktlarga SMS yuboring. Bir nechta kontaktni birdaniga tanlash mumkin.
          </DialogDescription>
        </DialogHeader>

        {error && (
          <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </div>
        )}

        <div className="grid gap-4 md:grid-cols-[1.2fr_1fr]">
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-neutral-500 dark:text-neutral-400" />
                <Input
                  placeholder="Kontakt qidirish..."
                  aria-label="Kontakt qidirish"
                  className="pl-9"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
              <Button variant="outline" size="sm" onClick={selectAllVisible} disabled={sendToAll || contacts.length === 0}>
                Ko&apos;ringanlarni tanlash
              </Button>
            </div>

            <div className="flex items-center justify-between rounded-md border border-border bg-neutral-200/30 dark:bg-neutral-800/30 px-3 py-2">
              <div className="flex items-center gap-2 text-sm">
                <Users className="h-4 w-4 text-neutral-500 dark:text-neutral-400" />
                <span>Jami: {totalContacts}</span>
                {!sendToAll && (
                  <Badge variant="secondary">{selectedCount} tanlandi</Badge>
                )}
              </div>
              <div className="flex items-center gap-2 text-sm">
                <span className={cn("text-neutral-500 dark:text-neutral-400", sendToAll && "text-neutral-950 dark:text-neutral-50")}>Barchaga</span>
                <Switch checked={sendToAll} onCheckedChange={setSendToAll} aria-label="Barcha kontaktlarga yuborish" />
              </div>
            </div>

            <ScrollArea className="h-64 rounded-md border border-border">
              {loading && contacts.length === 0 ? (
                <div className="p-4 text-sm text-neutral-500 dark:text-neutral-400">Yuklanmoqda...</div>
              ) : contacts.length === 0 ? (
                <div className="p-4 text-sm text-neutral-500 dark:text-neutral-400">Telefon raqamli kontakt topilmadi</div>
              ) : (
                <div className="divide-y divide-border/60">
                  {contacts.map((contact) => (
                    <label
                      key={contact.id}
                      className={cn(
                        "flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-neutral-200/40 dark:hover:bg-neutral-800/40",
                        sendToAll && "opacity-50 pointer-events-none"
                      )}
                    >
                      <Checkbox
                        checked={selectedIds.has(contact.id)}
                        onCheckedChange={() => toggleSelect(contact.id)}
                      />
                      <div className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate font-medium">
                          {contact.name || "Nomsiz kontakt"}
                        </span>
                        <span className="text-xs text-neutral-500 dark:text-neutral-400">{contact.phone}</span>
                      </div>
                    </label>
                  ))}
                  {page * PAGE_SIZE < totalContacts && (
                    <div className="p-2 text-center">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={loading}
                        onClick={() => void fetchContacts(query, page + 1)}
                      >
                        {loading ? "Yuklanmoqda..." : "Yana yuklash"}
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </ScrollArea>

            {!sendToAll && selectedIds.size > 0 && (
              <Button variant="ghost" size="sm" onClick={clearSelection}>
                Tanlovni tozalash
              </Button>
            )}
          </div>

          <div className="space-y-3">
            <div className="space-y-2">
              <Label>Shablon</Label>
              <Select
                onValueChange={(value) => {
                  const template = templateOptions.find((item) => item.id === value)
                  if (template) setMessage(template.body)
                }}
              >
                <SelectTrigger aria-label="Shablon">
                  <SelectValue placeholder="Shablon tanlang" />
                </SelectTrigger>
                <SelectContent>
                  {templateOptions.length === 0 ? (
                    <SelectItem value="empty" disabled>
                      Shablon topilmadi
                    </SelectItem>
                  ) : (
                    templateOptions.map((template) => (
                      <SelectItem key={template.id} value={template.id}>
                        {template.name}
                      </SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="sms-broadcast-text">SMS matni</Label>
              <Textarea
                id="sms-broadcast-text"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                rows={8}
                placeholder="SMS matni..."
                aria-invalid={isTooLong}
                aria-describedby="sms-broadcast-length"
              />
              <p
                id="sms-broadcast-length"
                className={cn("text-xs text-neutral-500 dark:text-neutral-400", isTooLong && "text-destructive dark:text-destructive")}
              >
                {messageLength}/{MAX_SMS_LENGTH}
                {isTooLong && ` — matnni ${messageLength - MAX_SMS_LENGTH} belgiga qisqartiring`}
              </p>
              {message.includes("{{") && (
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  {"{{contact.name}}"} kabi o'zgaruvchilar yuborishda har bir mijozning ma'lumotiga almashtiriladi.
                </p>
              )}
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={sending}>
            Bekor qilish
          </Button>
          <Button onClick={() => void handleSend()} disabled={sending || isTooLong}>
            {sending ? "Yuborilmoqda..." : "SMS yuborish"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
