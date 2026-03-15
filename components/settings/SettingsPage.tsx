'use client'

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { 
  Building2, 
  GitFork, 
  Bell, 
  MapPin, 
  Layers, 
  Users, 
  MessageSquare, 
  Settings as SettingsIcon,
  Shield,
  Zap,
  BarChart3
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
import { TikTokSettings } from './TikTokSettings'
import { HttpsmsSettings } from './HttpsmsSettings'
import WebformsSettings from './WebformsSettings'
import WebhookSubscriptionsSettings from './WebhookSubscriptionsSettings'
import BranchesSettings from './BranchesSettings'
import SavedRepliesSettings from './SavedRepliesSettings'
import RolesSettings from './RolesSettings'
import WorkflowBuilder from './WorkflowBuilder'
import ReportBuilder from './ReportBuilder'

type BootstrapWorkspaceResponse = {
  workspace?: {
    hasBranches?: boolean
  }
}

type BootstrapMeResponse = {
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

function IntegrationSettingsContent({ workspaceId }: { workspaceId?: string }) {
  return (
    <div className="space-y-8">
      <section>
        <div className="mb-6">
          <h3 className="text-xl font-semibold text-foreground">Messengerlar Integratsiyasi</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Ijtimoiy tarmoqlar va messenjerlarni ulash orqali barcha xabarlarni bir joyda boshqaring
          </p>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-4">
          <TelegramSettings workspaceId={workspaceId} />
          <WhatsAppWebSettings />
          <InstagramSettings />
          <FacebookSettings />
          <TikTokSettings />
          <HttpsmsSettings />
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
      <div className="flex flex-wrap gap-2 p-1 bg-muted rounded-xl w-fit">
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

type TabType = 'workspace' | 'pipelines' | 'reminders' | 'branches' | 'departments' | 'members' | 'integrations' | 'roles' | 'workflows' | 'reports' | 'others'
type PermissionMatrix = Record<string, Record<string, boolean>>

const ALLOWED_TABS: TabType[] = [
  'workspace',
  'pipelines',
  'reminders',
  'branches',
  'departments',
  'members',
  'integrations',
  'roles',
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
  const [activeTab, setActiveTab] = useState<TabType>('workspace')
  const [hasBranches, setHasBranches] = useState<boolean | null>(null)
  const [userRole, setUserRole] = useState<string | null>(null)
  const [systemRole, setSystemRole] = useState<string | null>(null)
  const [workspaceId, setWorkspaceId] = useState<string | undefined>(undefined)
  const [permissions, setPermissions] = useState<PermissionMatrix>({})
  const [loading, setLoading] = useState(true)
  const [bootstrapError, setBootstrapError] = useState<string | null>(null)
  const [permissionsError, setPermissionsError] = useState<string | null>(null)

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
      setHasBranches(false)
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

    setHasBranches(workspaceData.workspace?.hasBranches || false)
    setUserRole(
      meData.membership?.displayRole ||
        meData.membership?.customRoleName ||
        (nextSystemRole === 'admin' ? 'admin' : null)
    )
    setSystemRole(nextSystemRole)
    setWorkspaceId(meData.membership?.workspaceId || undefined)

    if (permissionsResult.status === 'fulfilled') {
      setPermissions((permissionsResult.value.permissions || {}) as PermissionMatrix)
    } else if (isAdmin) {
      setPermissions({})
    } else {
      setPermissions({})
      setPermissionsError("Ruxsatlarni yuklab bo'lmadi. Bo'limlar ko'rsatiladi, lekin ayrim amallar ichki API tekshiruvlarida rad etilishi mumkin.")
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

  const requestedTab = resolveTab(searchParams?.get('tab'))
  const selectedTab = requestedTab ?? activeTab

  const isAdmin = systemRole === 'admin'
  const can = (resource: string, action: string = 'view') =>
    isAdmin || permissionsError !== null || !!permissions?.[resource]?.[action]

  const tabs = useMemo(() => [
    { id: 'workspace', label: 'Ish maydoni', icon: Building2, resource: 'settings', action: 'view' },
    { id: 'pipelines', label: 'Voronkalar', icon: GitFork, resource: 'pipelines', action: 'view' },
    { id: 'reminders', label: 'Eslatmalar', icon: Bell, resource: 'automations', action: 'view' },
    ...(hasBranches ? [
      { id: 'branches', label: 'Filiallar', icon: MapPin, resource: 'settings', action: 'view' },
      { id: 'departments', label: 'Bo\'limlar', icon: Layers, resource: 'settings', action: 'view' },
    ] : []),
    { id: 'members', label: 'Xodimlar', icon: Users, resource: 'members', action: 'view' },
    { id: 'roles', label: 'Rollar', icon: Shield, resource: 'settings', action: 'view' },
    { id: 'integrations', label: 'Messengerlar', icon: MessageSquare, resource: 'settings', action: 'view' },
    { id: 'workflows', label: 'Workflow', icon: Zap, resource: 'workflows', action: 'view' },
    { id: 'reports', label: 'Hisobotlar', icon: BarChart3, resource: 'reports', action: 'view' },
    { id: 'others', label: 'Boshqalar', icon: SettingsIcon, resource: 'settings', action: 'view' },
  ] as const, [hasBranches])

  const visibleTabs = tabs.filter((tab) => can(tab.resource, tab.action))
  const effectiveActiveTab: TabType = visibleTabs.length
    ? (visibleTabs.some((tab) => tab.id === selectedTab) ? selectedTab : (visibleTabs[0].id as TabType))
    : selectedTab

  if (loading) return <SettingsPageSkeleton />

  if (bootstrapError) {
    return (
      <div className="mx-auto max-w-4xl space-y-4 pb-8">
        <Card className="rounded-xl border-border bg-card shadow-sm">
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
    const tabPermissionMap: Record<TabType, { resource: string; action: string }> = {
      workspace: { resource: 'settings', action: 'view' },
      pipelines: { resource: 'pipelines', action: 'view' },
      reminders: { resource: 'automations', action: 'view' },
      branches: { resource: 'settings', action: 'view' },
      departments: { resource: 'settings', action: 'view' },
      members: { resource: 'members', action: 'view' },
      integrations: { resource: 'settings', action: 'view' },
      roles: { resource: 'settings', action: 'view' },
      workflows: { resource: 'workflows', action: 'view' },
      reports: { resource: 'reports', action: 'view' },
      others: { resource: 'settings', action: 'view' },
    }

    const tabPermission = tabPermissionMap[effectiveActiveTab]
    if (tabPermission && !can(tabPermission.resource, tabPermission.action)) {
      return <div className="p-8 text-center text-muted-foreground">Bu bo'limga kirish huquqingiz yo'q.</div>
    }

    switch (effectiveActiveTab) {
      case 'workspace':
        return <GeneralSettings userRole={userRole} canEditSettings={can('settings', 'edit')} />
      case 'pipelines':
        return <PipelinesSettings />
      case 'reminders':
        return <AutomationsSettings />
      case 'branches':
        return hasBranches ? <BranchesSettings defaultView="branches" /> : <div className="p-8 text-center text-muted-foreground">Filiallar yoqilgan emas.</div>
      case 'departments':
        return hasBranches ? <BranchesSettings defaultView="departments" /> : <div className="p-8 text-center text-muted-foreground">Bo'limlar uchun avval filiallarni yoqing.</div>
      case 'members':
        return <MembersSettings />
      case 'integrations':
        return (
          <Suspense fallback={<div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-4">{Array.from({ length: 6 }).map((_, index) => <Skeleton key={index} className="h-44 w-full rounded-xl" />)}</div>}>
            <IntegrationSettingsContent workspaceId={workspaceId} />
          </Suspense>
        )
        case 'roles':
          return <RolesSettings />
        case 'workflows':
          return <WorkflowBuilder />
        case 'reports':
          return <ReportBuilder />
      case 'others':
        return (
          <div className="space-y-6">
            <CustomFieldsSettings canEdit={can('settings', 'edit')} />
            <LeadSourcesSettings />
            <WebformsSettings />
            <SavedRepliesSettings />
            {can('settings', 'edit') ? (
              <WebhookSubscriptionsSettings />
            ) : (
              <Card className="border-border/70 shadow-none">
                <CardHeader>
                  <CardTitle className="text-base">Webhook obunalari</CardTitle>
                  <CardDescription>
                    Bu bo&apos;limni boshqarish uchun `settings:edit` huquqi kerak.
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
              className="inline-flex items-center rounded-md bg-background px-3 py-2 text-sm font-medium text-foreground ring-1 ring-border transition-colors hover:bg-muted"
            >
              Qayta urinish
            </button>
          </CardContent>
        </Card>
      ) : null}

      <Card className="gap-0 rounded-xl border-border bg-card shadow-sm">
        <CardHeader className="border-b border-border/60">
          <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="text-lg tracking-tight">Sozlamalar</CardTitle>
                <Badge variant="secondary">
                  {visibleTabs.length} ta bo&apos;lim
                </Badge>
              </div>
              <CardDescription>Workspace konfiguratsiyasi.</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4 pt-4">
          <div className="inline-flex w-full flex-wrap gap-1.5 rounded-lg border border-border/60 bg-muted/20 p-1.5">
            {visibleTabs.map((tab) => {
              const Icon = tab.icon
              const isActive = effectiveActiveTab === tab.id
              
              return (
                <button
                  key={tab.id}
                  onClick={() => {
                    const nextTab = tab.id as TabType
                    setActiveTab(nextTab)
                    const params = new URLSearchParams(searchParams?.toString() ?? '')
                    params.set('tab', nextTab)
                    const query = params.toString()
                    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false })
                  }}
                  className={cn(
                    "inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium transition-all",
                    isActive 
                      ? "bg-background text-foreground shadow-sm ring-1 ring-border/60" 
                      : "text-muted-foreground hover:bg-background/70 hover:text-foreground"
                  )}
                >
                  <Icon className={cn("h-4 w-4", isActive ? "text-foreground" : "text-muted-foreground")} />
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
