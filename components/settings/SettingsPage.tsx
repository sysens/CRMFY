'use client'

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import {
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
import { cn } from '@/lib/utils'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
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
import {
  isDocumentRoleName,
  isManagerRoleName,
  isOperatorRoleName,
  isSellerRoleName,
} from '@/lib/shared/business-rules'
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
    <div className="space-y-8">
      <section>
        <div className="mb-6">
          <h3 className="text-xl font-semibold text-neutral-950 dark:text-neutral-50">Messengerlar Integratsiyasi</h3>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-4">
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
      </section>
    </div>
  )
}

function SettingsPageSkeleton() {
  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      <div className="space-y-2">
        <Skeleton className="h-9 w-44" />
        <Skeleton className="h-4 w-72" />
      </div>
      <div className="flex flex-wrap gap-2 p-1 bg-neutral-200 dark:bg-neutral-800 rounded-xl w-fit">
        {Array.from({ length: 7 }).map((_, index) => (
          <Skeleton key={index} className="h-9 w-28 rounded-lg" />
        ))}
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {Array.from({ length: 6 }).map((_, index) => (
          <Skeleton key={index} className="h-36 w-full rounded-xl" />
        ))}
      </div>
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

  const openTab = async (tab: string) => {
    if (hasUnsavedChanges()) {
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
    params.set('tab', tab)
    router.push(`${pathname}?${params.toString()}`, { scroll: false })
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
  const selectedTab = resolveTab(searchParams?.get('tab')) ?? 'workspace'

  const isAdmin = systemRole === 'admin'
  const can = useCallback(
    (resource: string, action: string = 'view') =>
      isAdmin || !!permissions?.[resource]?.[action],
    [isAdmin, permissions]
  )
  const normalizedRole = userRole?.trim() || ''
  const isOperator = isOperatorRoleName(normalizedRole)
  const isSeller = isSellerRoleName(normalizedRole)
  const isDocuments = isDocumentRoleName(normalizedRole)
  const isManager = isManagerRoleName(normalizedRole)

  const shouldShowBranchTab = structureMode === 'BRANCH_DEPARTMENT'
  const shouldShowDepartmentTab = true
  const canOpenWorkspaceTab = true
  const canOpenSettingsAdminTabs = isAdmin || can('settings', 'view')
  const canOpenIntegrationsTab = isAdmin || can('settings', 'view') || can('inbox', 'view')
  // Ozpermit — Turkiya yashash ruxsatnomasi moduliga tegishli; modul o'chiq bo'lsa yashiriladi
  const canOpenOzpermitTab = canOpenSettingsAdminTabs && isWorkspaceModuleEnabled('tr_residence')

  const tabs = useMemo(() => [
    { id: 'workspace', label: 'Ish maydoni', icon: Building2, visible: canOpenWorkspaceTab },
    { id: 'modules', label: 'Modullar va lokalizatsiya', icon: Puzzle, visible: canOpenSettingsAdminTabs },
    { id: 'pipelines', label: 'Voronkalar', icon: GitFork, visible: can('pipelines', 'view') },
    { id: 'reminders', label: 'Avtomatizatsiya', icon: Bot, visible: can('automations', 'view') },
    ...(shouldShowBranchTab ? [
      { id: 'branches', label: 'Filiallar', icon: MapPin, visible: canOpenSettingsAdminTabs },
    ] : []),
    ...(shouldShowDepartmentTab ? [
      { id: 'departments', label: 'Bo\'limlar', icon: Layers, visible: canOpenSettingsAdminTabs },
    ] : []),
    { id: 'members', label: 'Xodimlar', icon: Users, visible: can('members', 'view') },
    { id: 'roles', label: 'Rollar', icon: Shield, visible: canOpenSettingsAdminTabs },
    { id: 'ozpermit', label: 'Ozpermit', icon: KeyRound, visible: canOpenOzpermitTab },
    { id: 'integrations', label: 'Messengerlar', icon: MessageSquare, visible: canOpenIntegrationsTab },
    { id: 'workflows', label: 'Jarayonlar', icon: Zap, visible: can('workflows', 'view') },
    { id: 'reports', label: 'Hisobotlar', icon: BarChart3, visible: can('reports', 'view') },
    { id: 'others', label: 'Boshqalar', icon: SettingsIcon, visible: canOpenSettingsAdminTabs },
  ] as const, [can, canOpenIntegrationsTab, canOpenOzpermitTab, canOpenSettingsAdminTabs, canOpenWorkspaceTab, shouldShowBranchTab, shouldShowDepartmentTab])

  const visibleTabs = tabs.filter((tab) => tab.visible)
  const effectiveActiveTab: TabType = visibleTabs.length
    ? (visibleTabs.some((tab) => tab.id === selectedTab) ? selectedTab : (visibleTabs[0].id as TabType))
    : selectedTab

  // Modul holati aniqlanmaguncha kutamiz — aks holda ?tab=ozpermit kabi havolalar boshqa tabga sakrab ketadi
  if (loading || workspaceSettingsLoading) return <SettingsPageSkeleton />

  if (bootstrapError) {
    return (
      <div className="mx-auto max-w-4xl space-y-4 pb-8">
        <Card className="rounded-xl border-border bg-neutral-50 dark:bg-neutral-900 shadow-sm">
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
          <div className="space-y-6">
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
          <Suspense fallback={<div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-4">{Array.from({ length: 6 }).map((_, index) => <Skeleton key={index} className="h-44 w-full rounded-xl" />)}</div>}>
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
          <div className="space-y-6">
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
    <div className="mx-auto max-w-7xl space-y-4 pb-8">
      {permissionsError ? (
        <Card className="border-amber-500/30 bg-amber-500/5 shadow-sm">
          <CardContent className="flex items-center justify-between gap-3 p-4">
            <p className="text-sm text-amber-700 dark:text-amber-300">{permissionsError}</p>
            <button
              type="button"
              onClick={() => void loadBootstrap()}
              className="inline-flex items-center rounded-md bg-neutral-50 dark:bg-neutral-950 px-3 py-2 text-sm font-medium text-neutral-950 dark:text-neutral-50 ring-1 ring-border transition-colors hover:bg-neutral-200 dark:hover:bg-neutral-800"
            >
              Qayta urinish
            </button>
          </CardContent>
        </Card>
      ) : null}

      <Card className="gap-0 rounded-xl border-border bg-neutral-50 dark:bg-neutral-900 shadow-sm">
        <CardHeader className="border-b border-border/60">
          <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="text-lg tracking-tight">Sozlamalar</CardTitle>
                <Badge variant="secondary">
                  {visibleTabs.length} ta bo&apos;lim
                </Badge>
              </div>
              <CardDescription>Kompaniya, xodimlar va integratsiyalar sozlamalari.</CardDescription>
              {!isAdmin && (isOperator || isSeller || isDocuments || isManager) ? (
                <div className="pt-1 text-xs text-neutral-500 dark:text-neutral-400">
                  Faol rol: {userRole}
                </div>
              ) : null}
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4 pt-4">
          <div className="inline-flex w-full flex-wrap gap-1.5">
            {visibleTabs.map((tab) => {
              const Icon = tab.icon
              const isActive = effectiveActiveTab === tab.id

              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => {
                    if (!isActive) void openTab(tab.id)
                  }}
                  className={cn(
                    "inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium transition-all",
                    isActive
                      ? "bg-neutral-50 dark:bg-neutral-800 text-neutral-950 dark:text-neutral-50 shadow-sm ring-1 ring-border/60"
                      : "text-neutral-500 dark:text-neutral-400 hover:bg-neutral-50/70 dark:hover:bg-neutral-800/50 hover:text-neutral-950 dark:hover:text-neutral-50"
                  )}
                >
                  <Icon className={cn("h-4 w-4", isActive ? "text-neutral-950 dark:text-neutral-50" : "text-neutral-500 dark:text-neutral-400")} />
                  {tab.label}
                </button>
              )
            })}
          </div>

          <div className="animate-in fade-in duration-300">
            {renderContent()}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

export default SettingsPage
