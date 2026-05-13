"use client"

import { useEffect, useState } from "react"
import { AlertTriangle, CheckCircle2, Inbox, Loader2, Users } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"
import { cn } from "@/lib/utils"

type Mode = "per_user" | "centralized"

interface Option {
  id: Mode
  title: string
  description: string
  icon: typeof Users
  highlights: string[]
}

const OPTIONS: Option[] = [
  {
    id: "per_user",
    title: "Har bir hodim o'zi ulaydi",
    description:
      "Standart rejim. Har bir Operator o'zining messenger akkauntini sozlamalarda ulaydi va faqat o'zining chatlarini ko'radi.",
    icon: Users,
    highlights: [
      "Hodimning o'zi qo'lda yangi lid yaratadi",
      "Inbox: faqat o'z akkauntidagi suhbatlar",
      "Mavjud workflow'ni o'zgartirmaydi (default)",
    ],
  },
  {
    id: "centralized",
    title: "Markazlashtirilgan (Admin ulaydi)",
    description:
      "Barcha messenger akkauntlarini faqat workspace administrator ulaydi. Kelgan har bir xabardan avtomatik Lead yaratiladi va 'Saralanmaganlar' bosqichiga tushadi.",
    icon: Inbox,
    highlights: [
      "Lidlar avtomatik 'Saralanmaganlar' bosqichida yig'iladi (faqat admin ko'radi)",
      "Robot avtomatik tarqatadi (round-robin, online Operatorlarga)",
      "Operator faqat o'ziga biriktirilgan lidlarning chatlarini ko'radi",
    ],
  },
]

interface DistributionConfig {
  roleName: string
  requireOnline: boolean
}

const InboxRoutingSettings = () => {
  const [mode, setMode] = useState<Mode>("per_user")
  const [pendingMode, setPendingMode] = useState<Mode>("per_user")
  const [backfill, setBackfill] = useState(true)
  const [distribution, setDistribution] = useState<DistributionConfig>({
    roleName: "Operator",
    requireOnline: true,
  })
  const [pendingDistribution, setPendingDistribution] = useState<DistributionConfig>({
    roleName: "Operator",
    requireOnline: true,
  })
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    void loadCurrent()
  }, [])

  const loadCurrent = async () => {
    setLoading(true)
    try {
      const res = await fetch("/api/settings/inbox-routing", { credentials: "include" })
      const body = (await res.json().catch(() => ({}))) as {
        mode?: Mode
        distribution?: DistributionConfig
        error?: string
      }
      if (!res.ok) throw new Error(body.error || "Yuklab bo'lmadi")
      const value = body.mode ?? "per_user"
      setMode(value)
      setPendingMode(value)
      const dist = body.distribution ?? { roleName: "Operator", requireOnline: true }
      setDistribution(dist)
      setPendingDistribution(dist)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Yuklab bo'lmadi")
    } finally {
      setLoading(false)
    }
  }

  const distributionChanged =
    pendingDistribution.roleName !== distribution.roleName ||
    pendingDistribution.requireOnline !== distribution.requireOnline
  const dirty = pendingMode !== mode || distributionChanged

  const handleSave = async () => {
    setSaving(true)
    try {
      const res = await fetchWithCsrf("/api/settings/inbox-routing", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: pendingMode,
          backfillAssignedUsers: pendingMode === "centralized" ? backfill : false,
          distribution: pendingDistribution,
        }),
      })
      const body = (await res.json().catch(() => ({}))) as {
        mode?: Mode
        distribution?: DistributionConfig
        backfilledConversations?: number
        error?: string
      }
      if (!res.ok) throw new Error(body.error || "Saqlab bo'lmadi")
      setMode(body.mode ?? pendingMode)
      if (body.distribution) {
        setDistribution(body.distribution)
        setPendingDistribution(body.distribution)
      }
      const backfilled = body.backfilledConversations ?? 0
      toast.success(
        backfilled > 0
          ? `Rejim saqlandi. ${backfilled} ta mavjud suhbat hodimlarga avtomatik biriktirildi.`
          : "Rejim saqlandi."
      )
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Saqlashda xatolik")
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Inbox tarqatish rejimi</CardTitle>
        <CardDescription>
          Messenger akkauntlari va kelgan lidlar qanday tarqatilishini boshqaring. Bu sozlama
          butun workspace uchun amal qiladi.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="h-6 w-6 animate-spin text-neutral-500" />
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid gap-3 md:grid-cols-2">
              {OPTIONS.map((option) => {
                const Icon = option.icon
                const isSelected = pendingMode === option.id
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => setPendingMode(option.id)}
                    className={cn(
                      "flex flex-col items-start gap-3 rounded-xl border p-4 text-left transition",
                      isSelected
                        ? "border-orange-500 bg-orange-500/5 ring-2 ring-orange-500/20"
                        : "border-border/60 bg-neutral-50 hover:border-orange-500/40 dark:bg-neutral-950"
                    )}
                  >
                    <div className="flex w-full items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div
                          className={cn(
                            "flex size-9 items-center justify-center rounded-lg",
                            isSelected
                              ? "bg-orange-500/15 text-orange-500"
                              : "bg-neutral-200 text-neutral-500 dark:bg-neutral-800"
                          )}
                        >
                          <Icon className="size-4" />
                        </div>
                        <div className="font-semibold">{option.title}</div>
                      </div>
                      {isSelected ? (
                        <CheckCircle2 className="size-5 text-orange-500" />
                      ) : null}
                    </div>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400">
                      {option.description}
                    </p>
                    <ul className="space-y-1 text-xs text-neutral-700 dark:text-neutral-300">
                      {option.highlights.map((line) => (
                        <li key={line} className="flex gap-1.5">
                          <span className="text-orange-500">•</span>
                          {line}
                        </li>
                      ))}
                    </ul>
                  </button>
                )
              })}
            </div>

            {pendingMode === "centralized" ? (
              <div className="space-y-3 rounded-xl border border-border/60 bg-neutral-100/40 px-4 py-4 dark:bg-neutral-900/40">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-semibold">Tarqatish roboti (round-robin)</p>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400">
                      &quot;Saralanmaganlar&quot; bosqichidan operatorlarga avtomatik biriktirish qoidasi
                    </p>
                  </div>
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  <div className="space-y-1">
                    <Label className="text-xs">Operator rolining nomi</Label>
                    <Input
                      value={pendingDistribution.roleName}
                      onChange={(e) =>
                        setPendingDistribution({ ...pendingDistribution, roleName: e.target.value })
                      }
                      placeholder="Operator"
                    />
                    <p className="text-[10px] text-neutral-500">
                      Custom roles ichidagi nom — mos rolga ega xodimlar tarqatishda ishtirok etadi.
                    </p>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Faqat online operatorlarga</Label>
                    <div className="flex items-center gap-2 pt-1">
                      <Switch
                        checked={pendingDistribution.requireOnline}
                        onCheckedChange={(checked) =>
                          setPendingDistribution({ ...pendingDistribution, requireOnline: checked })
                        }
                      />
                      <span className="text-xs text-neutral-500 dark:text-neutral-400">
                        {pendingDistribution.requireOnline
                          ? "Faqat ONLINE statusdagilar"
                          : "Hammasiga (offline ham mumkin)"}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            ) : null}

            {pendingMode === "centralized" && mode !== "centralized" ? (
              <div className="space-y-3 rounded-lg border border-amber-500/30 bg-amber-500/5 px-4 py-3">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 size-4 text-amber-500" />
                  <div className="space-y-2">
                    <p className="text-sm font-medium text-amber-700 dark:text-amber-400">
                      E&apos;tibor: bu o&apos;zgarish butun workspace uchun amal qiladi
                    </p>
                    <p className="text-xs text-amber-700/80 dark:text-amber-400/80">
                      Operatorlar endi faqat o&apos;zlariga biriktirilgan chatlarni ko&apos;radi.
                      Yangi xabarlar avtomatik &quot;Saralanmaganlar&quot; bosqichiga tushadi va
                      &quot;Robotlar&quot; sozlamasidagi tarqatish qoidasi bo&apos;yicha
                      operatorlarga yetib boradi.
                    </p>
                    <Label className="mt-2 flex items-center gap-2 text-xs text-amber-700 dark:text-amber-400">
                      <Checkbox
                        checked={backfill}
                        onCheckedChange={(value) => setBackfill(value === true)}
                      />
                      Mavjud suhbatlarni hodimlariga avtomatik biriktirib qo&apos;y (channel
                      egasi orqali)
                    </Label>
                  </div>
                </div>
              </div>
            ) : null}

            <div className="flex items-center justify-end gap-2">
              {dirty ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setPendingMode(mode)}
                  disabled={saving}
                >
                  Bekor qilish
                </Button>
              ) : null}
              <Button onClick={handleSave} disabled={!dirty || saving} size="sm">
                {saving ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : null}
                Saqlash
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

export default InboxRoutingSettings
