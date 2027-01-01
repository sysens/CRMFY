'use client'

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import useSWR from 'swr'
import {
  ArrowLeft,
  Bot,
  Building2,
  GitFork,
  MapPin,
  Layers,
  Users,
  MessageSquare,
  Settings as SettingsIcon,
  Shield,
  Zap,
  BarChart3,
  KeyRound,
  Puzzle
} from 'lucide-react'
import { api } from '@/lib/client/api'
import { cn } from '@/lib/utils'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'

import GeneralSettings from './GeneralSettings'
import MembersSettings from './MembersSettings'
import AutomationsSettings from './AutomationsSettings'
import CustomFieldsSettings from './CustomFieldsSettings'
import { InstagramSettings } from './InstagramSettings'
import { FacebookSettings } from './FacebookSettings'
import LeadSourcesSettings from './LeadSourcesSettings'
import PipelinesSettings from './PipelinesSettings'
import TelegramSettings from './TelegramSettings'
import { WhatsAppWebSettings } from './WhatsAppWebSettings'
import WhatsAppSettings from './WhatsAppSettings'
import { TikTokSettings } from './TikTokSettings'
import { HttpsmsSettings } from './HttpsmsSettings'
import { EmailSmtpSettings } from './EmailSmtpSettings'
import { SipTelephonySettings } from './SipTelephonySettings'
import { UtelSettings } from './UtelSettings'
import WebformsSettings from './WebformsSettings'
import WebhookSubscriptionsSettings from './WebhookSubscriptionsSettings'
import BranchesSettings from './BranchesSettings'
import SavedRepliesSettings from './SavedRepliesSettings'
import RolesSettings from './RolesSettings'
import WorkflowBuilder from './WorkflowBuilder'
import ReportBuilder from './ReportBuilder'
import SalesScriptsSettings from './SalesScriptsSettings'
import InboxRoutingSettings from './InboxRoutingSettings'
import PenaltyRulesSettings from './PenaltyRulesSettings'
import SalaryConfigSettings from './SalaryConfigSettings'
import SalesTargetSettings from './SalesTargetSettings'
import CustomerPortalAccessSettings from './CustomerPortalAccessSettings'
import ModulesLocalizationSettings from './ModulesLocalizationSettings'
import type { WorkspaceStructureMode } from '@/lib/types/api'
import { useWorkspaceSettings } from '@/lib/client/hooks/use-workspace-settings'
import { useConfirmDialog } from '@/components/ui/confirm-dialog'
import { hasUnsavedChanges } from './unsaved-changes'

type BootstrapWorkspaceResponse = {
  workspace?: {
    structureMode?: WorkspaceStructureMode
    hasBranches?: boolean
  }
}

type BootstrapMeResponse = {
  user?: {
    name?: string | null
    email?: string | null
    isAdmin?: boolean
  }
  membership?: {
    displayRole?: string | null
    customRoleName?: string | null
    role?: string | null
    workspaceId?: string | null
  }
}

type BootstrapPermissionsResponse = {
  permissions?: PermissionMatrix
}

async function fetchBootstrapJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { credentials: 'include', cache: 'no-store' })
  const body = (await response.json().catch(() => ({}))) as { error?: string } & T

  if (!response.ok) {
    throw new Error(body.error || `Failed to load ${url}`)
  }

  return body
}

const INTEGRATION_GRID = 'grid grid-cols-[repeat(auto-fill,minmax(min(100%,260px),1fr))] gap-3 *:data-[slot=card]:max-w-none'

function IntegrationSettingsContent({
  workspaceId,
  isAdmin,
  isPlatformAdmin,
  adminName,
}: {
  workspaceId?: string
  isAdmin: boolean
  isPlatformAdmin: boolean
  adminName: string
}) {
  return (
    <div className={INTEGRATION_GRID}>
      <TelegramSettings workspaceId={workspaceId} />
      <WhatsAppWebSettings />
      <WhatsAppSettings />
      <InstagramSettings />
      <FacebookSettings />
      <TikTokSettings />
      {isAdmin || isPlatformAdmin ? <HttpsmsSettings adminName={adminName} /> : null}
      {/* Bu kanallarni server faqat ish maydoni administratoriga ochadi */}
      {isAdmin ? (
        <>
          <EmailSmtpSettings adminName={adminName} />
          <SipTelephonySettings adminName={adminName} />
          <UtelSettings />
        </>
      ) : null}
    </div>
  )
}

const PAGE = 'inbox-theme telegram-theme @container h-full text-(--chat-text)'
/** Ro'yxat va bo'lim yonma-yon: joy yetmasa, Telegram'ning telefondagi ilovasidek bittasi ko'rinadi */
const LIST_PANE = 'w-full overflow-y-auto rounded-3xl bg-(--chat-panel) p-2 shadow-[0_0_4px_rgb(0_0_0/0.1)] @5xl:w-80'
const SECTION_PANE = 'min-w-0 flex-1 flex-col overflow-hidden rounded-3xl bg-(--settings-page) shadow-[0_0_4px_rgb(0_0_0/0.1)] @5xl:flex'

function SettingsPageSkeleton() {
  return (
    <div className={PAGE}>
      <div className="flex h-full gap-3 md:p-2.5">
        <div className={LIST_PANE}>
          <Skeleton className="mx-auto mt-4 size-24 rounded-full" />
          <Skeleton className="mx-auto mt-3 mb-6 h-6 w-40" />
          {Array.from({ length: 9 }).map((_, index) => (
            <Skeleton key={index} className="mx-2 my-3 h-7" />
          ))}
        </div>
        <div className={cn(SECTION_PANE, 'hidden gap-3 p-4')}>
          <Skeleton className="h-10 w-48" />
          <Skeleton className="h-64 w-full rounded-xl" />
          <Skeleton className="h-40 w-full rounded-xl" />
        </div>
      </div>
    </div>
  )
}

interface ProfileResponse {
  user?: { name?: string | null; email?: string | null; phone?: string | null; avatarUrl?: string | null }
}

function ProfileHeader({ role }: { role: string | null }) {
  // Kalit sahifa qobig'idagi bilan bir xil: profil saqlanganda u yangilaydi
  const { data } = useSWR<ProfileResponse>('/api/me', (url: string) => api.request<ProfileResponse>(url), { revalidateOnFocus: false })
  const { name, email, phone, avatarUrl } = data?.user ?? {}
  const title = name || email || ''

  return (
    <div className="flex flex-col items-center px-4 pt-4 pb-5 text-center">
      <Avatar className="size-24">
        <AvatarImage src={avatarUrl || undefined} alt="" className="object-cover" />
        <AvatarFallback className="bg-primary text-4xl font-medium text-primary-foreground">{title.charAt(0).toUpperCase()}</AvatarFallback>
      </Avatar>
      <p className="mt-3 max-w-full text-xl font-medium wrap-anywhere">{title}</p>
      <p className="max-w-full text-(--chat-secondary) wrap-anywhere">{[phone || email, role === 'admin' ? 'Admin' : role].filter(Boolean).join(' • ')}</p>
    </div>
  )
}

type TabType = 'workspace' | 'modules' | 'pipelines' | 'reminders' | 'branches' | 'departments' | 'members' | 'integrations' | 'roles' | 'ozpermit' | 'workflows' | 'reports' | 'others'
type PermissionMatrix = Record<string, Record<string, boolean>>

const ALLOWED_TABS: TabType[] = [
  'workspace',
  'modules',
  'pipelines',
  'reminders',
  'branches',
  'departments',
  'members',
  'integrations',
  'roles',
  'ozpermit',
  'workflows',
  'reports',
  'others',
]

function resolveTab(value: string | null | undefined): TabType | null {
  if (!value) {
    return null
  }

  return ALLOWED_TABS.includes(value as TabType) ? (value as TabType) : null
}

const SettingsPage = () => {
  const router = useRouter()
  const pathname = usePathname() ?? '/settings'
  const searchParams = useSearchParams()
  const { confirmAsync } = useConfirmDialog()
  const [structureMode, setStructureMode] = useState<WorkspaceStructureMode>('FLAT')
  const [userRole, setUserRole] = useState<string | null>(null)
  const [systemRole, setSystemRole] = useState<string | null>(null)
  const [isPlatformAdmin, setIsPlatformAdmin] = useState(false)
  const [adminName, setAdminName] = useState('')
  const [workspaceId, setWorkspaceId] = useState<string | undefined>(undefined)
  const [permissions, setPermissions] = useState<PermissionMatrix>({})
  const [loading, setLoading] = useState(true)
  const [bootstrapError, setBootstrapError] = useState<string | null>(null)
  const [permissionsError, setPermissionsError] = useState<string | null>(null)
  const { isEnabled: isWorkspaceModuleEnabled, isLoading: workspaceSettingsLoading } = useWorkspaceSettings()

  /** `null` tor ekranda bo'limlar ro'yxatiga qaytaradi */
  const openTab = async (tab: TabType | null) => {
    const isLeaving = tab !== (resolveTab(searchParams?.get('tab')) ?? 'workspace')
    if (isLeaving && hasUnsavedChanges()) {
      const confirmed = await confirmAsync({
        title: "Saqlanmagan o'zgarishlar",
        message: "Kiritilgan ma'lumotlar saqlanmagan. Boshqa bo'limga o'tsangiz, ular yo'qoladi.",
        confirmLabel: "O'tish",
        cancelLabel: 'Qolish',
        variant: 'destructive',
      })
      if (!confirmed) return
    }
    const params = new URLSearchParams(searchParams?.toString() ?? '')
    if (tab) params.set('tab', tab)
    else params.delete('tab')
    router.push(params.size ? `${pathname}?${params}` : pathname, { scroll: false })
  }

  const loadBootstrap = useCallback(async () => {
    setLoading(true)
    setBootstrapError(null)
    setPermissionsError(null)

    const [workspaceResult, meResult, permissionsResult] = await Promise.allSettled([
      fetchBootstrapJson<BootstrapWorkspaceResponse>('/api/settings/workspace'),
      fetchBootstrapJson<BootstrapMeResponse>('/api/me'),
      fetchBootstrapJson<BootstrapPermissionsResponse>('/api/me/permissions'),
    ])

    if (workspaceResult.status === 'rejected' || meResult.status === 'rejected') {
      setStructureMode('FLAT')
      setUserRole(null)
      setSystemRole(null)
      setWorkspaceId(undefined)
      setPermissions({})
      setBootstrapError("Sozlamalarni yuklab bo'lmadi. Qayta urinib ko'ring.")
      setLoading(false)
      return
    }

    const workspaceData = workspaceResult.value
    const meData = meResult.value
    const nextSystemRole = meData.membership?.role || null
    const isAdmin = nextSystemRole === 'admin'
    // Tizim admini "Filiallar bor" bilan yaratgan eski kompaniyalarda faqat hasBranches saqlangan
    const nextStructureMode = workspaceData.workspace?.hasBranches
      ? 'BRANCH_DEPARTMENT'
      : workspaceData.workspace?.structureMode || 'FLAT'

    setStructureMode(nextStructureMode)
    setUserRole(
      meData.membership?.displayRole ||
        meData.membership?.customRoleName ||
        (nextSystemRole === 'admin' ? 'admin' : null)
    )
    setSystemRole(nextSystemRole)
    setIsPlatformAdmin(Boolean(meData.user?.isAdmin))
    setAdminName((meData.user?.name || meData.user?.email || '').trim())
    setWorkspaceId(meData.membership?.workspaceId || undefined)

    if (permissionsResult.status === 'fulfilled') {
      setPermissions((permissionsResult.value.permissions || {}) as PermissionMatrix)
    } else if (isAdmin) {
      setPermissions({})
    } else {
      setPermissions({})
      setPermissionsError("Ruxsatlarni yuklab bo'lmadi. Ruxsat aniqlanmaguncha yopiq bo'limlar ko'rsatilmaydi.")
    }

    setLoading(false)
  }, [])

  useEffect(() => {
    const bootstrapTimer = window.setTimeout(() => {
      void loadBootstrap()
    }, 0)

    return () => {
      window.clearTimeout(bootstrapTimer)
    }
  }, [loadBootstrap])

  // Bo'lim faqat manzildan olinadi: brauzerning orqaga/oldinga tugmalari shu bilan ishlaydi
  const openedTab = resolveTab(searchParams?.get('tab'))
  const selectedTab = openedTab ?? 'workspace'

  const isAdmin = systemRole === 'admin'
  const can = useCallback(
    (resource: string, action: string = 'view') =>
      isAdmin || !!permissions?.[resource]?.[action],
    [isAdmin, permissions]
  )

  const shouldShowBranchTab = structureMode === 'BRANCH_DEPARTMENT'
  const canOpenWorkspaceTab = true
  const canOpenSettingsAdminTabs = isAdmin || can('settings', 'view')
  const canOpenIntegrationsTab = isAdmin || can('settings', 'view') || can('inbox', 'view')
  // Ozpermit — Turkiya yashash ruxsatnomasi moduliga tegishli; modul o'chiq bo'lsa yashiriladi
  const canOpenOzpermitTab = canOpenSettingsAdminTabs && isWorkspaceModuleEnabled('tr_residence')

  const tabGroups = useMemo(() => [
    [
      { id: 'workspace', label: 'Ish maydoni', icon: Building2, color: 'bg-blue-500', visible: canOpenWorkspaceTab },
      { id: 'modules', label: 'Modullar va lokalizatsiya', icon: Puzzle, color: 'bg-violet-500', visible: canOpenSettingsAdminTabs },
    ],
    [
      { id: 'members', label: 'Xodimlar', icon: Users, color: 'bg-orange-500', visible: can('members', 'view') },
      { id: 'roles', label: 'Rollar', icon: Shield, color: 'bg-green-600', visible: canOpenSettingsAdminTabs },
      { id: 'departments', label: 'Bo\'limlar', icon: Layers, color: 'bg-cyan-600', visible: canOpenSettingsAdminTabs },
      { id: 'branches', label: 'Filiallar', icon: MapPin, color: 'bg-red-500', visible: shouldShowBranchTab && canOpenSettingsAdminTabs },
    ],
    [
      { id: 'integrations', label: 'Messengerlar', icon: MessageSquare, color: 'bg-sky-500', visible: canOpenIntegrationsTab },
      { id: 'pipelines', label: 'Voronkalar', icon: GitFork, color: 'bg-indigo-500', visible: can('pipelines', 'view') },
      { id: 'reminders', label: 'Avtomatizatsiya', icon: Bot, color: 'bg-teal-600', visible: can('automations', 'view') },
      { id: 'workflows', label: 'Jarayonlar', icon: Zap, color: 'bg-amber-600', visible: can('workflows', 'view') },
      { id: 'reports', label: 'Hisobotlar', icon: BarChart3, color: 'bg-pink-500', visible: can('reports', 'view') },
    ],
    [
      { id: 'ozpermit', label: 'Ozpermit', icon: KeyRound, color: 'bg-emerald-600', visible: canOpenOzpermitTab },
      { id: 'others', label: 'Boshqalar', icon: SettingsIcon, color: 'bg-gray-500', visible: canOpenSettingsAdminTabs },
    ],
  ] as const, [can, canOpenIntegrationsTab, canOpenOzpermitTab, canOpenSettingsAdminTabs, canOpenWorkspaceTab, shouldShowBranchTab])

  const visibleGroups = tabGroups.map((group) => group.filter((tab) => tab.visible)).filter((group) => group.length > 0)
  const visibleTabs = visibleGroups.flat()
  const effectiveActiveTab: TabType = visibleTabs.length
    ? (visibleTabs.some((tab) => tab.id === selectedTab) ? selectedTab : (visibleTabs[0].id as TabType))
    : selectedTab

  // Modul holati aniqlanmaguncha kutamiz — aks holda ?tab=ozpermit kabi havolalar boshqa tabga sakrab ketadi
  if (loading || workspaceSettingsLoading) return <SettingsPageSkeleton />

  if (bootstrapError) {
    return (
      <div className={cn(PAGE, 'mx-auto max-w-4xl md:p-2.5')}>
        <Card>
          <CardHeader>
            <CardTitle className="text-lg tracking-tight">Sozlamalarni yuklab bo&apos;lmadi</CardTitle>
            <CardDescription>{bootstrapError}</CardDescription>
          </CardHeader>
          <CardContent>
            <button
              type="button"
              onClick={() => void loadBootstrap()}
              className="inline-flex items-center rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
            >
              Qayta urinish
            </button>
          </CardContent>
        </Card>
      </div>
    )
  }

  const renderContent = () => {
    const tabVisibilityMap: Record<TabType, boolean> = {
      workspace: true,
      modules: canOpenSettingsAdminTabs,
      pipelines: can('pipelines', 'view'),
      reminders: can('automations', 'view'),
      branches: canOpenSettingsAdminTabs,
      departments: canOpenSettingsAdminTabs,
      members: can('members', 'view'),
      integrations: canOpenIntegrationsTab,
      roles: canOpenSettingsAdminTabs,
      ozpermit: canOpenOzpermitTab,
      workflows: can('workflows', 'view'),
      reports: can('reports', 'view'),
      others: canOpenSettingsAdminTabs,
    }

    if (!tabVisibilityMap[effectiveActiveTab]) {
      return <div className="p-8 text-center text-neutral-500 dark:text-neutral-400">Bu bo'limga kirish huquqingiz yo'q.</div>
    }

    switch (effectiveActiveTab) {
      case 'workspace':
        return (
          <div className="space-y-3">
            <GeneralSettings userRole={userRole} canEditSettings={can('settings', 'edit')} />
            {isAdmin ? <InboxRoutingSettings /> : null}
            {can('settings', 'edit') ? <SalesTargetSettings /> : null}
            {can('settings', 'edit') ? <SalaryConfigSettings /> : null}
            {can('settings', 'edit') ? <PenaltyRulesSettings /> : null}
          </div>
        )
      case 'modules':
        return <ModulesLocalizationSettings canEdit={can('settings', 'edit')} />
      case 'pipelines':
        return (
          <PipelinesSettings
            permissions={{
              createPipeline: can('pipelines', 'create'),
              editPipeline: can('pipelines', 'edit'),
              deletePipeline: can('pipelines', 'delete'),
              createStage: can('deal_stages', 'create'),
              editStage: can('deal_stages', 'edit'),
              deleteStage: can('deal_stages', 'delete'),
            }}
          />
        )
      case 'reminders':
        return (
          <AutomationsSettings
            canCreate={can('automations', 'create')}
            canEdit={can('automations', 'edit')}
            canDelete={can('automations', 'delete')}
          />
        )
      case 'branches':
        return shouldShowBranchTab ? <BranchesSettings defaultView="branches" canEdit={can('settings', 'edit')} /> : <div className="p-8 text-center text-neutral-500 dark:text-neutral-400">Filiallar bu workspace uchun yoqilmagan.</div>
      case 'departments':
        return <BranchesSettings defaultView="departments" canEdit={can('settings', 'edit')} />
      case 'members':
        return <MembersSettings />
      case 'integrations':
        return (
          <Suspense fallback={<div className={INTEGRATION_GRID}>{Array.from({ length: 6 }).map((_, index) => <Skeleton key={index} className="h-44 w-full rounded-xl" />)}</div>}>
            <IntegrationSettingsContent workspaceId={workspaceId} isAdmin={isAdmin} isPlatformAdmin={isPlatformAdmin} adminName={adminName} />
          </Suspense>
        )
        case 'roles':
          return <RolesSettings canEdit={can('settings', 'edit')} />
        case 'ozpermit':
          return <CustomerPortalAccessSettings canEdit={can('settings', 'edit')} />
        case 'workflows':
          return (
            <WorkflowBuilder
              canCreate={can('workflows', 'create')}
              canEdit={can('workflows', 'edit')}
              canDelete={can('workflows', 'delete')}
            />
          )
        case 'reports':
          return <ReportBuilder />
      case 'others':
        return (
          <div className="space-y-3">
            <CustomFieldsSettings canEdit={can('settings', 'edit')} />
            <LeadSourcesSettings canEdit={can('settings', 'edit')} />
            <SalesScriptsSettings canEdit={can('settings', 'edit')} />
            <WebformsSettings />
            <SavedRepliesSettings
              canCreate={can('inbox', 'create')}
              canEdit={can('inbox', 'edit')}
              canDelete={can('inbox', 'delete')}
            />
            {can('settings', 'edit') ? (
              <WebhookSubscriptionsSettings />
            ) : (
              <Card className="border-border/70 shadow-none">
                <CardHeader>
                  <CardTitle className="text-base">Webhook obunalari</CardTitle>
                  <CardDescription>
                    Bu bo&apos;limni boshqarish uchun &quot;Sozlamalarni tahrirlash&quot; huquqi kerak.
                  </CardDescription>
                </CardHeader>
              </Card>
            )}
          </div>
        )
      default:
        return null
    }
  }

  return (
    <div className={PAGE}>
      <div className="flex h-full gap-3 md:p-2.5">
        <nav aria-label="Sozlamalar bo'limlari" className={cn(LIST_PANE, openedTab && 'hidden @5xl:block')}>
          <ProfileHeader role={userRole} />
          {visibleGroups.map((group) => (
            <div key={group[0].id} className="border-t border-border py-1.5">
              {group.map(({ id, label, icon: Icon, color }) => {
                const isActive = effectiveActiveTab === id
                return (
                  <button
                    key={id}
                    type="button"
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => {
                      if (id !== openedTab) void openTab(id)
                    }}
                    className={cn(
                      'flex h-12 w-full items-center gap-4 rounded-xl px-3 text-left text-base outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      // Tor ekranda ro'yxat ochiq turganda hali bo'lim tanlanmagan
                      isActive ? 'hover:bg-(--chat-field) @5xl:bg-primary @5xl:text-primary-foreground @5xl:hover:bg-primary' : 'hover:bg-(--chat-field)'
                    )}
                  >
                    <span className={cn('grid size-7 shrink-0 place-items-center rounded-sm text-white', color)}>
                      <Icon size={18} aria-hidden />
                    </span>
                    <span className="truncate">{label}</span>
                  </button>
                )
              })}
            </div>
          ))}
        </nav>

        <section aria-labelledby="settings-section-title" className={cn(SECTION_PANE, openedTab ? 'flex' : 'hidden')}>
          <header className="flex h-14 shrink-0 items-center gap-2 bg-(--chat-panel) px-3 @5xl:px-6">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="rounded-full text-(--chat-secondary) @5xl:hidden dark:bg-transparent"
              onClick={() => void openTab(null)}
              aria-label="Sozlamalar ro'yxatiga qaytish"
            >
              <ArrowLeft className="size-6" />
            </Button>
            <h2 id="settings-section-title" className="truncate text-xl font-medium">
              {visibleTabs.find((tab) => tab.id === effectiveActiveTab)?.label}
            </h2>
          </header>
          <div key={effectiveActiveTab} className="@container/section min-h-0 flex-1 overflow-y-auto p-2.5 @5xl:p-4">
            <div className="mx-auto max-w-5xl space-y-3">
              {permissionsError ? (
                <Card className="border-amber-500/30 bg-amber-500/5">
                  <CardContent className="flex items-center justify-between gap-3">
                    <p className="text-amber-700 dark:text-amber-300">{permissionsError}</p>
                    <Button type="button" variant="outline" onClick={() => void loadBootstrap()}>
                      Qayta urinish
                    </Button>
                  </CardContent>
                </Card>
              ) : null}
              {renderContent()}
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}

export default SettingsPage
