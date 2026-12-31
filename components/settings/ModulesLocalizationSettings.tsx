'use client'

import { useMemo, useState } from 'react'
import useSWR, { mutate as globalMutate } from 'swr'
import { toast } from 'sonner'
import {
  Bot,
  Building2,
  Globe,
  Loader2,
  Puzzle,
  RefreshCw,
  Save,
  TriangleAlert,
  WandSparkles,
} from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { IndustryPresetPicker } from '@/components/onboarding/IndustryPresetPicker'
import { TimeZoneSelect } from '@/components/onboarding/TimeZoneSelect'
import { CURRENCY_OPTIONS, LOCALE_LABELS } from '@/components/onboarding/localization-options'
import { pickChanged } from '@/lib/client/changed-fields'
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'
import { useWorkspaceSettings } from '@/lib/client/hooks/use-workspace-settings'
import { isCountryCode } from '@/lib/shared/countries'
import {
  SUPPORTED_LOCALES,
  WORKSPACE_MODULES,
  WORKSPACE_MODULE_KEYS,
  getIndustryPreset,
  isIndustryKey,
  isSupportedCurrency,
  isSupportedLocale,
  type WorkspaceModuleKey,
  type WorkspaceSettingsDto,
} from '@/lib/shared/workspace-modules'
import { fetchWithNetworkError } from '@/lib/client/error-handling'
import { useUnsavedChanges } from './unsaved-changes'

const WORKSPACE_SETTINGS_KEY = '/api/settings/workspace'
const AUTOMATION_SETTINGS_KEY = '/api/settings/automation'
const PERMISSIONS_KEY = '/api/me/permissions'
/** Lead SLA monitor sukut bo'yicha faqat shu sohada yoqilgan */
const LEAD_SLA_DEFAULT_INDUSTRY = 'education_consulting'

class HttpError extends Error {
  constructor(message: string, public status: number) {
    super(message)
    this.name = 'HttpError'
  }
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetchWithNetworkError(url, { credentials: 'include', cache: 'no-store' })
  const body = (await response.json().catch(() => ({}))) as { error?: string } & T
  if (!response.ok) {
    throw new HttpError(body.error || `So'rov bajarilmadi (${response.status})`, response.status)
  }
  return body
}

interface WorkspaceSettingsResponse {
  settings?: WorkspaceSettingsDto
}

interface LeadSlaSettings {
  leadSlaEnabled: boolean | null
  leadSlaEffective: boolean
}

interface AutomationSettingsResponse {
  settings?: LeadSlaSettings
}

interface SelectOption {
  value: string
  label: string
}

interface FormState {
  industry: string
  enabledModules: WorkspaceModuleKey[]
  defaultCurrency: string
  timezone: string
  locale: string
  country: string
}

function toFormState(settings: WorkspaceSettingsDto): FormState {
  return {
    industry: settings.industry,
    enabledModules: [...settings.enabledModules],
    defaultCurrency: settings.defaultCurrency,
    timezone: settings.timezone,
    locale: settings.locale,
    country: settings.country ?? '',
  }
}

function serializeForm(form: FormState): string {
  return JSON.stringify({
    ...form,
    enabledModules: [...form.enabledModules].sort(),
    country: form.country.trim().toUpperCase(),
  })
}

function hasSameModules(left: readonly WorkspaceModuleKey[], right: readonly WorkspaceModuleKey[]): boolean {
  return left.length === right.length && left.every((key) => right.includes(key))
}

interface ModulesLocalizationSettingsProps {
  canEdit: boolean
}

export default function ModulesLocalizationSettings({ canEdit }: ModulesLocalizationSettingsProps) {
  const { data, error, isLoading, mutate } = useSWR<WorkspaceSettingsResponse, Error>(
    WORKSPACE_SETTINGS_KEY,
    (url: string) => fetchJson<WorkspaceSettingsResponse>(url),
    { revalidateOnFocus: false }
  )
  const settings = data?.settings ?? null

  if (isLoading && !settings) {
    return (
      <div className="space-y-6">
        <Card>
          <CardContent className="space-y-4 py-6">
            <Skeleton className="h-6 w-56" />
            <div className="grid gap-2 sm:grid-cols-2">
              {Array.from({ length: 4 }).map((_, index) => (
                <Skeleton key={index} className="h-20 w-full" />
              ))}
            </div>
            <Skeleton className="h-10 w-full max-w-md" />
          </CardContent>
        </Card>
      </div>
    )
  }

  if (!settings) {
    return (
      <Card className="border-destructive/20 bg-destructive/5">
        <CardHeader>
          <CardTitle className="text-base">Sozlamalarni yuklab bo&apos;lmadi</CardTitle>
          <CardDescription>{error?.message || "Workspace sozlamalari topilmadi."}</CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="outline" size="sm" onClick={() => void mutate()}>
            <RefreshCw className="h-4 w-4" />
            Qayta urinish
          </Button>
        </CardContent>
      </Card>
    )
  }

  const handleSaved = async (next: WorkspaceSettingsDto | undefined) => {
    if (next) {
      await mutate((current) => ({ ...(current ?? {}), settings: next }), { revalidate: false })
    } else {
      await mutate()
    }
  }

  return (
    <div className="space-y-6">
      {/* Saqlangandan keyin settings o'zgaradi va forma yangi qiymatlar bilan qayta ochiladi */}
      <WorkspaceModulesForm
        key={serializeForm(toFormState(settings))}
        settings={settings}
        canEdit={canEdit}
        onSaved={handleSaved}
      />
      <LeadSlaSettingsCard canEdit={canEdit} industry={settings.industry} />
    </div>
  )
}

interface WorkspaceModulesFormProps {
  settings: WorkspaceSettingsDto
  canEdit: boolean
  onSaved: (next: WorkspaceSettingsDto | undefined) => Promise<void>
}

function WorkspaceModulesForm({ settings, canEdit, onSaved }: WorkspaceModulesFormProps) {
  const { refresh: refreshWorkspaceSettings } = useWorkspaceSettings()
  const savedForm = useMemo(() => toFormState(settings), [settings])
  const [form, setForm] = useState<FormState>(savedForm)
  const [saving, setSaving] = useState(false)

  const preset = getIndustryPreset(form.industry)
  const presetModules: readonly WorkspaceModuleKey[] = preset.modules
  const presetMatchesModules = hasSameModules(form.enabledModules, presetModules)
  const industryChanged = form.industry !== savedForm.industry
  const modulesBeingDisabled = savedForm.enabledModules.filter((key) => !form.enabledModules.includes(key))
  const normalizedCountry = form.country.trim().toUpperCase()
  // Avval saqlangan noto'g'ri kod boshqa sozlamalarni saqlashga xalaqit bermaydi
  const countryValid =
    normalizedCountry === '' || normalizedCountry === savedForm.country || isCountryCode(normalizedCountry)
  const isDirty = serializeForm(form) !== serializeForm(savedForm)
  useUnsavedChanges(isDirty)
  const readOnly = !canEdit || saving

  const currencyOptions = useMemo<SelectOption[]>(() => {
    if (!form.defaultCurrency || isSupportedCurrency(form.defaultCurrency)) return CURRENCY_OPTIONS
    return [{ value: form.defaultCurrency, label: form.defaultCurrency }, ...CURRENCY_OPTIONS]
  }, [form.defaultCurrency])

  const localeOptions = useMemo<SelectOption[]>(() => {
    const supported: SelectOption[] = SUPPORTED_LOCALES.map((code) => ({
      value: code,
      label: `${LOCALE_LABELS[code]} (${code})`,
    }))
    if (!form.locale || isSupportedLocale(form.locale)) return supported
    return [{ value: form.locale, label: form.locale }, ...supported]
  }, [form.locale])

  const updateForm = (patch: Partial<FormState>) => setForm((current) => ({ ...current, ...patch }))

  const toggleModule = (key: WorkspaceModuleKey, enabled: boolean) => {
    setForm((current) => ({
      ...current,
      enabledModules: enabled
        ? Array.from(new Set([...current.enabledModules, key]))
        : current.enabledModules.filter((item) => item !== key),
    }))
  }

  const applyPresetModules = () => {
    updateForm({ enabledModules: [...presetModules] })
    toast.info(`"${preset.label}" preset modullari qo'llandi. O'zgarishni saqlashni unutmang.`)
  }

  const handleSave = async () => {
    if (!canEdit) return
    if (!countryValid) {
      toast.error("Bunday mamlakat kodi yo'q (masalan: UZ, TR, KZ)")
      return
    }

    // Faqat o'zgargan qiymat yuboriladi: server rad etadigan eski qiymatlar qayta ketmaydi
    const payload: Record<string, unknown> = pickChanged(
      { ...savedForm, country: savedForm.country || null },
      {
        industry: form.industry,
        defaultCurrency: form.defaultCurrency,
        timezone: form.timezone,
        locale: form.locale,
        country: normalizedCountry || null,
      }
    )
    if (!hasSameModules(form.enabledModules, savedForm.enabledModules)) payload.enabledModules = form.enabledModules

    setSaving(true)
    try {
      const response = await fetchWithCsrf(WORKSPACE_SETTINGS_KEY, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const body = (await response.json().catch(() => ({}))) as {
        error?: string
        settings?: WorkspaceSettingsDto
      }
      if (!response.ok) {
        throw new Error(body.error || "Sozlamalarni saqlab bo'lmadi")
      }

      toast.success('Modullar va lokalizatsiya sozlamalari saqlandi')
      // Navigatsiya, ruxsatlar matritsasi va modulga bog'liq bo'limlar yangilansin
      await Promise.all([
        refreshWorkspaceSettings(),
        globalMutate(PERMISSIONS_KEY),
        globalMutate(AUTOMATION_SETTINGS_KEY),
        onSaved(body.settings),
      ])
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Xatolik yuz berdi')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-6">
      {!canEdit ? (
        <div className="rounded-lg border border-border bg-neutral-100 px-4 py-3 text-sm text-neutral-600 dark:bg-neutral-900 dark:text-neutral-300">
          Siz bu sozlamalarni faqat ko&apos;ra olasiz. O&apos;zgartirish uchun &quot;Sozlamalarni tahrirlash&quot; huquqi kerak.
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Building2 className="h-5 w-5 shrink-0 text-neutral-500 dark:text-neutral-400" />
            <div>
              <CardTitle>Soha (sanoat)</CardTitle>
              <CardDescription>
                Soha voronka shablonlari va tavsiya etilgan modullarni belgilaydi.
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <IndustryPresetPicker
            value={form.industry}
            onChange={(industry) => updateForm({ industry })}
            disabled={readOnly}
          />
          {!isIndustryKey(form.industry) ? (
            <p className="text-xs text-amber-700 dark:text-amber-300">
              Joriy soha qiymati ({form.industry}) ro&apos;yxatda yo&apos;q — yangisini tanlang.
            </p>
          ) : null}

          {industryChanged || !presetMatchesModules ? (
            <div className="flex flex-col gap-3 rounded-lg border border-orange-500/30 bg-orange-500/5 p-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-neutral-700 dark:text-neutral-300">
                Sohani o&apos;zgartirish modullarni avtomatik o&apos;zgartirmaydi.
                {presetMatchesModules
                  ? ' Yoqilgan modullar tanlangan soha presetiga mos.'
                  : ` "${preset.label}" presetida: ${
                      presetModules.length > 0
                        ? presetModules.map((key) => WORKSPACE_MODULES[key].label).join(', ')
                        : "qo'shimcha modul yo'q"
                    }.`}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={applyPresetModules}
                disabled={readOnly || presetMatchesModules}
              >
                <WandSparkles className="h-4 w-4" />
                Preset modullarini qo&apos;llash
              </Button>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Puzzle className="h-5 w-5 shrink-0 text-neutral-500 dark:text-neutral-400" />
            <div>
              <CardTitle>Modullar</CardTitle>
              <CardDescription>
                CRM yadrosi (lidlar, bitimlar, kontaktlar, inbox, vazifalar) doim yoqilgan. Sohaga xos
                imkoniyatlarni shu yerda yoqing yoki o&apos;chiring.
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {WORKSPACE_MODULE_KEYS.map((key) => {
            const moduleDefinition = WORKSPACE_MODULES[key]
            const checked = form.enabledModules.includes(key)
            const switchId = `workspace-module-${key}`
            return (
              <div
                key={key}
                className="flex items-start justify-between gap-4 rounded-lg border border-border p-3"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Label htmlFor={switchId} className="text-sm font-medium">
                      {moduleDefinition.label}
                    </Label>
                    {presetModules.includes(key) ? (
                      <Badge variant="outline" className="text-[10px]">Preset tarkibida</Badge>
                    ) : null}
                  </div>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">{moduleDefinition.description}</p>
                </div>
                <Switch
                  id={switchId}
                  checked={checked}
                  onCheckedChange={(value) => toggleModule(key, value)}
                  disabled={readOnly}
                />
              </div>
            )
          })}

          <div
            className={
              modulesBeingDisabled.length > 0
                ? 'flex gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-200'
                : 'flex gap-2 rounded-lg border border-border bg-neutral-100 p-3 text-xs text-neutral-600 dark:bg-neutral-900 dark:text-neutral-400'
            }
          >
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <p>
              {modulesBeingDisabled.length > 0
                ? `${modulesBeingDisabled.map((key) => WORKSPACE_MODULES[key].label).join(', ')} o'chiriladi. `
                : null}
              Modulni o&apos;chirish uning bo&apos;limlari va ma&apos;lumotlarini yashiradi, lekin hech narsani
              o&apos;chirib yubormaydi — modul qayta yoqilsa, ma&apos;lumotlar yana ko&apos;rinadi.
            </p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Globe className="h-5 w-5 shrink-0 text-neutral-500 dark:text-neutral-400" />
            <div>
              <CardTitle>Lokalizatsiya</CardTitle>
              <CardDescription>Valyuta, vaqt mintaqasi, til va mamlakat.</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="grid gap-5 md:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="workspace-currency">Asosiy valyuta</Label>
            <Select
              value={form.defaultCurrency}
              onValueChange={(defaultCurrency) => updateForm({ defaultCurrency })}
              disabled={readOnly}
            >
              <SelectTrigger id="workspace-currency" className="w-full">
                <SelectValue placeholder="Valyuta tanlang" />
              </SelectTrigger>
              <SelectContent>
                {currencyOptions.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="workspace-timezone">Vaqt mintaqasi</Label>
            <TimeZoneSelect
              id="workspace-timezone"
              value={form.timezone}
              onChange={(timezone) => updateForm({ timezone })}
              disabled={readOnly}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="workspace-locale">Til</Label>
            <Select
              value={form.locale}
              onValueChange={(locale) => updateForm({ locale })}
              disabled={readOnly}
            >
              <SelectTrigger id="workspace-locale" className="w-full">
                <SelectValue placeholder="Til tanlang" />
              </SelectTrigger>
              <SelectContent>
                {localeOptions.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              Hozircha faqat o&apos;zbekcha interfeys to&apos;liq tayyor. Boshqa tillar bosqichma-bosqich qo&apos;shiladi.
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="workspace-country">Mamlakat (ixtiyoriy)</Label>
            <Input
              id="workspace-country"
              value={form.country}
              onChange={(event) =>
                updateForm({ country: event.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2) })
              }
              placeholder="UZ"
              maxLength={2}
              className="max-w-[120px] uppercase"
              disabled={readOnly}
              aria-invalid={!countryValid}
            />
            <p className={countryValid ? 'text-xs text-neutral-500 dark:text-neutral-400' : 'text-xs text-destructive'}>
              {countryValid
                ? 'Mamlakatning 2 harfli xalqaro kodi (masalan: UZ, TR, KZ).'
                : "Bunday mamlakat kodi yo'q. 2 harfli xalqaro kodni kiriting (masalan: UZ, TR, KZ)."}
            </p>
          </div>
        </CardContent>
      </Card>

      {canEdit ? (
        <div className="flex items-center justify-end gap-2">
          {isDirty ? (
            <Button variant="ghost" onClick={() => setForm(savedForm)} disabled={saving}>
              Bekor qilish
            </Button>
          ) : null}
          <Button onClick={() => void handleSave()} disabled={saving || !isDirty || !countryValid}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            <span className="ml-1">Saqlash</span>
          </Button>
        </div>
      ) : null}
    </div>
  )
}

type LeadSlaMode = 'default' | 'on' | 'off'

function toLeadSlaMode(value: boolean | null): LeadSlaMode {
  if (value === true) return 'on'
  if (value === false) return 'off'
  return 'default'
}

function fromLeadSlaMode(mode: LeadSlaMode): boolean | null {
  if (mode === 'on') return true
  if (mode === 'off') return false
  return null
}

interface LeadSlaSettingsCardProps {
  canEdit: boolean
  /** Saqlangan soha — "default" rejimdagi natijani ko'rsatish uchun */
  industry: string
}

function LeadSlaSettingsCard({ canEdit, industry }: LeadSlaSettingsCardProps) {
  const { data, error, isLoading, mutate } = useSWR<AutomationSettingsResponse, Error>(
    AUTOMATION_SETTINGS_KEY,
    (url: string) => fetchJson<AutomationSettingsResponse>(url),
    { revalidateOnFocus: false, shouldRetryOnError: false }
  )
  const settings = data?.settings ?? null
  const [draftMode, setDraftMode] = useState<LeadSlaMode | null>(null)
  const [saving, setSaving] = useState(false)

  const savedMode = settings ? toLeadSlaMode(settings.leadSlaEnabled) : 'default'
  const mode = draftMode ?? savedMode
  const isDirty = settings !== null && mode !== savedMode
  useUnsavedChanges(isDirty)
  const defaultEnabledForIndustry = industry === LEAD_SLA_DEFAULT_INDUSTRY
  const errorStatus = error instanceof HttpError ? error.status : null

  const handleSave = async () => {
    if (!canEdit || !isDirty) return
    setSaving(true)
    try {
      const response = await fetchWithCsrf(AUTOMATION_SETTINGS_KEY, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ leadSlaEnabled: fromLeadSlaMode(mode) }),
      })
      const body = (await response.json().catch(() => ({}))) as { error?: string } & AutomationSettingsResponse
      if (!response.ok) {
        throw new Error(body.error || "Avtomatlashtirish sozlamasini saqlab bo'lmadi")
      }
      if (body.settings) {
        await mutate({ settings: body.settings }, { revalidate: false })
      } else {
        await mutate()
      }
      setDraftMode(null)
      toast.success('Lid SLA monitori sozlamasi saqlandi')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Xatolik yuz berdi')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <Bot className="h-5 w-5 shrink-0 text-neutral-500 dark:text-neutral-400" />
          <div>
            <CardTitle>Avtomatlashtirish</CardTitle>
            <CardDescription>Tizim tomonidan fonda bajariladigan avtomatik jarayonlar.</CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-medium text-neutral-950 dark:text-neutral-50">Lid SLA monitori</p>
            {settings ? (
              <Badge variant={settings.leadSlaEffective ? 'default' : 'outline'}>
                {settings.leadSlaEffective ? 'Hozir yoqilgan' : "Hozir o'chirilgan"}
              </Badge>
            ) : null}
          </div>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            Yangi lid bilan 2 soat ichida bog&apos;lanilmasa, mas&apos;ul xodim va adminlarga ogohlantirish
            yuboriladi. Nomida &quot;Bog&apos;lanib bo&apos;lmadi&quot; bor bosqichda 7 kun, &quot;O&apos;ylab&quot; bor
            bosqichda 20 kun turgan lidlar avtomatik ravishda &quot;Keraksiz&quot; (yopilgan) holatiga o&apos;tkaziladi.
          </p>
        </div>

        {isLoading && !settings ? (
          <Skeleton className="h-9 w-full max-w-sm" />
        ) : errorStatus === 404 ? (
          <p className="rounded-lg border border-border bg-neutral-100 px-3 py-2 text-sm text-neutral-600 dark:bg-neutral-900 dark:text-neutral-400">
            Bu sozlama serverning joriy versiyasida hali mavjud emas.
          </p>
        ) : errorStatus === 403 ? (
          <p className="text-sm text-neutral-500 dark:text-neutral-400">
            Bu sozlamani ko&apos;rish uchun &quot;Sozlamalarni ko&apos;rish&quot; huquqi kerak.
          </p>
        ) : error || !settings ? (
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2">
            <p className="text-sm text-destructive">{error?.message || "Sozlamani yuklab bo'lmadi"}</p>
            <Button variant="outline" size="sm" onClick={() => void mutate()}>
              <RefreshCw className="h-4 w-4" />
              Qayta urinish
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <Select
              value={mode}
              onValueChange={(value) => setDraftMode(value as LeadSlaMode)}
              disabled={!canEdit || saving}
            >
              <SelectTrigger className="w-full sm:w-80" aria-label="Lid SLA monitori rejimi">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="default">
                  {`Sanoat bo'yicha (standart) — ${defaultEnabledForIndustry ? 'yoqilgan' : "o'chirilgan"}`}
                </SelectItem>
                <SelectItem value="on">Yoqilgan</SelectItem>
                <SelectItem value="off">O&apos;chirilgan</SelectItem>
              </SelectContent>
            </Select>
            {canEdit ? (
              <div className="flex items-center gap-2">
                {isDirty ? (
                  <Button variant="ghost" size="sm" onClick={() => setDraftMode(null)} disabled={saving}>
                    Bekor qilish
                  </Button>
                ) : null}
                <Button size="sm" onClick={() => void handleSave()} disabled={!isDirty || saving}>
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                  Saqlash
                </Button>
              </div>
            ) : null}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
