"use client"

import { useEffect, useState } from "react"
import { Loader2, Save } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { resolveErrorToastMessage } from "@/lib/client/error-handling"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"
import { toast } from "sonner"

interface PenaltyRule {
  id: string
  code: string
  label: string
  amountCents: number
  thresholdMinutes: number | null
  enabled: boolean
}

const PenaltyRulesSettings = () => {
  const [rules, setRules] = useState<PenaltyRule[]>([])
  const [loading, setLoading] = useState(true)
  const [savingId, setSavingId] = useState<string | null>(null)

  useEffect(() => {
    const loadRules = async () => {
      try {
        const res = await fetch("/api/salary/penalty-rules", { credentials: "include" })
        const body = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(body.error || "Jarima qoidalarini yuklab bo'lmadi")
        setRules(body.rules || [])
      } catch (err) {
        toast.error(resolveErrorToastMessage(err, "Jarima qoidalarini yuklab bo'lmadi. Internet aloqasini tekshiring."))
      } finally {
        setLoading(false)
      }
    }

    void loadRules()
  }, [])

  const handleSave = async (rule: PenaltyRule) => {
    setSavingId(rule.id)
    try {
      const res = await fetchWithCsrf("/api/salary/penalty-rules", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: rule.code,
          label: rule.label,
          amountCents: rule.amountCents,
          thresholdMinutes: rule.thresholdMinutes,
          enabled: rule.enabled,
        }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error || "Saqlashda xatolik")
      toast.success(`${rule.label} saqlandi`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Saqlashda xatolik")
    } finally {
      setSavingId(null)
    }
  }

  const updateLocal = (id: string, patch: Partial<PenaltyRule>) => {
    setRules((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)))
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Shtraflar sozlamalari</CardTitle>
        <CardDescription>
          Kech kelish va boshqa qoidabuzarliklar uchun avtomatik kesilishlar miqdori.
          Mablag&apos;lar so&apos;mda kiritiladi (kunlik to&apos;plamadan ayriladi).
        </CardDescription>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="h-6 w-6 animate-spin text-neutral-500" />
          </div>
        ) : (
          <div className="space-y-4">
            {rules.map((rule) => (
              <div
                key={rule.id}
                className="grid grid-cols-1 gap-3 rounded-lg border border-border/60 bg-neutral-50 p-4 dark:bg-neutral-950 md:grid-cols-[1.4fr_1fr_1fr_auto_auto]"
              >
                <div className="space-y-1">
                  <Label htmlFor={`${rule.id}-label`} className="text-xs">Tavsif</Label>
                  <Input
                    id={`${rule.id}-label`}
                    value={rule.label}
                    onChange={(e) => updateLocal(rule.id, { label: e.target.value })}
                  />
                  <p className="text-[10px] text-neutral-500">code: {rule.code}</p>
                </div>
                <div className="space-y-1">
                  <Label htmlFor={`${rule.id}-amount`} className="text-xs">Shtraf summasi (so&apos;m)</Label>
                  <Input
                    id={`${rule.id}-amount`}
                    type="number"
                    inputMode="numeric"
                    min={0}
                    value={Math.round(rule.amountCents / 100)}
                    onChange={(e) =>
                      updateLocal(rule.id, { amountCents: (Number(e.target.value) || 0) * 100 })
                    }
                  />
                </div>
                {rule.code === "ABSENT" ? (
                  <p className="self-end text-xs text-neutral-500 dark:text-neutral-400">
                    Ish kunida umuman kelmagan xodimga qo&apos;llanadi.
                  </p>
                ) : (
                  <div className="space-y-1">
                    <Label htmlFor={`${rule.id}-threshold`} className="text-xs">
                      {rule.code === "EARLY_LEAVE" ? "Erta ketish chegarasi (daqiqa)" : "Kechikish chegarasi (daqiqa)"}
                    </Label>
                    <Input
                      id={`${rule.id}-threshold`}
                      type="number"
                      inputMode="numeric"
                      min={0}
                      value={rule.thresholdMinutes ?? ""}
                      placeholder="—"
                      onChange={(e) => {
                        const raw = e.target.value.trim()
                        updateLocal(rule.id, {
                          thresholdMinutes: raw === "" ? null : Number(raw),
                        })
                      }}
                    />
                  </div>
                )}
                <div className="flex flex-col items-start gap-1">
                  <Label htmlFor={`${rule.id}-enabled`} className="text-xs">Yoqilgan</Label>
                  <Switch
                    id={`${rule.id}-enabled`}
                    checked={rule.enabled}
                    onCheckedChange={(checked) => updateLocal(rule.id, { enabled: checked })}
                  />
                </div>
                <div className="flex items-end">
                  <Button onClick={() => handleSave(rule)} disabled={savingId === rule.id} size="sm">
                    {savingId === rule.id ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Save className="h-4 w-4" />
                    )}
                    <span className="ml-1.5">Saqlash</span>
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

export default PenaltyRulesSettings
