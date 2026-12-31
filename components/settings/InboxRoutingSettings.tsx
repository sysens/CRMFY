"use client"

import { useEffect, useState } from "react"
import { AlertTriangle, CheckCircle2, Inbox, Loader2, Users } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { resolveErrorToastMessage } from "@/lib/client/error-handling"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"
import { cn } from "@/lib/utils"
import { useUnsavedChanges } from "./unsaved-changes"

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
    title: "Har bir xodim o'zi ulaydi",
    description:
      "Standart rejim. Har bir Operator o'zining messenger akkauntini sozlamalarda ulaydi va faqat o'zining chatlarini ko'radi.",
    icon: Users,
    highlights: [
      "Telegram'dan yozgan yangi mijoz hisob egasiga lid bo'lib tushadi, boshqa kanallarda lid qo'lda yaratiladi",
      "Inbox: faqat o'z akkauntidagi suhbatlar",
      "Mavjud ish tartibini o'zgartirmaydi (standart)",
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
  const [roleNames, setRoleNames] = useState<string[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    const loadRoleNames = async () => {
      try {
        const res = await fetch("/api/roles?includePermissions=false", { credentials: "include" })
        if (!res.ok) throw new Error()
        const body = (await res.json()) as { roles?: Array<{ name: string; isSystem?: boolean }> }
        // Admin roli taqsimotda qatnashmaydi
        setRoleNames((body.roles ?? []).filter((role) => !role.isSystem).map((role) => role.name))
      } catch {
        toast.error("Rollar ro'yxatini yuklab bo'lmadi")
      }
    }

    const loadCurrent = async () => {
      try {
        const res = await fetch("/api/settings/inbox-routing", { credentials: "include" })
        const body = (await res.json().catch(() => ({}))) as {
          mode?: Mode
          distribution?: DistributionConfig
          error?: string
        }
        if (!res.ok) throw new Error(body.error || "Chatlarni taqsimlash sozlamasini yuklab bo'lmadi")
        const value = body.mode ?? "per_user"
        setMode(value)
        setPendingMode(value)
        const dist = body.distribution ?? { roleName: "Operator", requireOnline: true }
        setDistribution(dist)
        setPendingDistribution(dist)
      } catch (err) {
        toast.error(resolveErrorToastMessage(err, "Chatlarni taqsimlash sozlamasini yuklab bo'lmadi. Internet aloqasini tekshiring."))
      } finally {
        setLoading(false)
      }
    }

    void loadCurrent()
    void loadRoleNames()
  }, [])

  const distributionChanged =
    pendingDistribution.roleName !== distribution.roleName ||
    pendingDistribution.requireOnline !== distribution.requireOnline
  const dirty = pendingMode !== mode || distributionChanged
  useUnsavedChanges(dirty)
  // Server rol nomini katta-kichik harfga qaramay solishtiradi
  const selectedRoleName =
    roleNames?.find((name) => name.toLowerCase() === pendingDistribution.roleName.toLowerCase()) ??
    pendingDistribution.roleName
  const isRoleMissing = roleNames !== null && !roleNames.includes(selectedRoleName)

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
          // Taqsimot faqat markazlashtirilgan rejimda ishlaydi va ko'rinadi
          ...(pendingMode === "centralized" ? { distribution: pendingDistribution } : {}),
        }),
      })
      const body = (await res.json().catch(() => ({}))) as {
        mode?: Mode
        distribution?: DistributionConfig
        backfilledConversations?: number
        movedLeadsCount?: number
        error?: string
      }
      if (!res.ok) throw new Error(body.error || "Rejim saqlanmadi. Birozdan keyin qayta urinib ko'ring.")
      setMode(body.mode ?? pendingMode)
      if (body.distribution) {
        setDistribution(body.distribution)
        setPendingDistribution(body.distribution)
      }
      const backfilled = body.backfilledConversations ?? 0
      const movedLeads = body.movedLeadsCount ?? 0
      toast.success(
        backfilled > 0
          ? `Rejim saqlandi. ${backfilled} ta mavjud suhbat xodimlarga avtomatik biriktirildi.`
          : movedLeads > 0
            ? `Rejim saqlandi. ${movedLeads} ta saralanmagan lid "Yangi lid" bosqichiga o'tkazildi.`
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
                        ? "border-primary bg-primary/5 ring-2 ring-primary/20"
                        : "border-border/60 bg-neutral-50 hover:border-primary/40 dark:bg-neutral-950"
                    )}
                  >
                    <div className="flex w-full items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div
                          className={cn(
                            "flex size-9 items-center justify-center rounded-lg",
                            isSelected
                              ? "bg-primary/15 text-primary"
                              : "bg-neutral-200 text-neutral-500 dark:bg-neutral-800"
                          )}
                        >
                          <Icon className="size-4" />
                        </div>
                        <div className="font-semibold">{option.title}</div>
                      </div>
                      {isSelected ? (
                        <CheckCircle2 className="size-5 text-primary" />
                      ) : null}
                    </div>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400">
                      {option.description}
                    </p>
                    <ul className="space-y-1 text-xs text-neutral-700 dark:text-neutral-300">
                      {option.highlights.map((line) => (
                        <li key={line} className="flex gap-1.5">
                          <span className="text-primary">•</span>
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
                    <Label htmlFor="distribution-role" className="text-xs">
                      Lidlarni oladigan rol
                    </Label>
                    <Select
                      value={selectedRoleName}
                      onValueChange={(roleName) => setPendingDistribution({ ...pendingDistribution, roleName })}
                    >
                      <SelectTrigger id="distribution-role" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {(roleNames ?? []).map((name) => (
                          <SelectItem key={name} value={name}>
                            {name}
                          </SelectItem>
                        ))}
                        {!roleNames?.includes(selectedRoleName) ? (
                          <SelectItem value={selectedRoleName}>
                            {isRoleMissing ? `${selectedRoleName} (topilmadi)` : selectedRoleName}
                          </SelectItem>
                        ) : null}
                      </SelectContent>
                    </Select>
                    <p className={cn("text-[10px]", isRoleMissing ? "text-red-500" : "text-neutral-500")}>
                      {isRoleMissing
                        ? "Bunday rol yo'q — lidlar taqsimlanmaydi. Ro'yxatdan boshqa rolni tanlang."
                        : "Shu rolga ega xodimlar tarqatishda ishtirok etadi."}
                    </p>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="distribution-online" className="text-xs">Faqat online operatorlarga</Label>
                    <div className="flex items-center gap-2 pt-1">
                      <Switch
                        id="distribution-online"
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
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-500" />
                  <div className="space-y-2">
                    <p className="text-sm font-medium text-amber-700 dark:text-amber-400">
                      E&apos;tibor: bu o&apos;zgarish butun workspace uchun amal qiladi
                    </p>
                    <p className="text-xs text-amber-700/80 dark:text-amber-400/80">
                      Operatorlar endi faqat o&apos;zlariga biriktirilgan chatlarni ko&apos;radi.
                      Yangi xabarlar avtomatik &quot;Saralanmaganlar&quot; bosqichiga tushadi va
                      yuqoridagi tarqatish qoidasi bo&apos;yicha operatorlarga yetib boradi.
                    </p>
                    <Label className="mt-2 flex items-center gap-2 text-xs text-amber-700 dark:text-amber-400">
                      <Checkbox
                        checked={backfill}
                        onCheckedChange={(value) => setBackfill(value === true)}
                      />
                      Mavjud suhbatlarni kanal egasi bo&apos;lgan xodimlarga avtomatik biriktirish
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
                  onClick={() => {
                    setPendingMode(mode)
                    setPendingDistribution(distribution)
                  }}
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
