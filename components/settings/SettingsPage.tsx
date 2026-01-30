'use client'

import { Suspense, useEffect, useState } from 'react'
import { 
  Building2, 
  GitFork, 
  Bell, 
  MapPin, 
  Layers, 
  Users, 
  MessageSquare, 
  Settings as SettingsIcon,
  Loader2,
  GraduationCap,
  FileText,
  Shield,
  DollarSign,
  Zap,
  BarChart3
} from 'lucide-react'
import { cn } from '@/lib/utils'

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
import WebformsSettings from './WebformsSettings'
import WebhookSubscriptionsSettings from './WebhookSubscriptionsSettings'
import BranchesSettings from './BranchesSettings'
import SavedRepliesSettings from './SavedRepliesSettings'
import UniversitiesSettings from './UniversitiesSettings'
import ApplicationsSettings from './ApplicationsSettings'
import DocumentTemplatesSettings from './DocumentTemplatesSettings'
import CommissionsSettings from './CommissionsSettings'
import RolesSettings from './RolesSettings'
import WorkflowBuilder from './WorkflowBuilder'
import ReportBuilder from './ReportBuilder'

function IntegrationSettingsContent({ workspaceId }: { workspaceId?: string }) {
  return (
    <div className="space-y-8">
      <section>
        <div className="mb-6">
          <h3 className="text-xl font-semibold text-gray-900 dark:text-white">Messengerlar Integratsiyasi</h3>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
            Ijtimoiy tarmoqlar va messenjerlarni ulash orqali barcha xabarlarni bir joyda boshqaring
          </p>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <TelegramSettings workspaceId={workspaceId} />
          <WhatsAppWebSettings />
          <InstagramSettings />
          <FacebookSettings />
          <TikTokSettings />
        </div>
      </section>
    </div>
  )
}

type TabType = 'workspace' | 'pipelines' | 'reminders' | 'branches' | 'departments' | 'members' | 'integrations' | 'universities' | 'applications' | 'documents' | 'commissions' | 'roles' | 'workflows' | 'reports' | 'others'

const SettingsPage = () => {
  const [activeTab, setActiveTab] = useState<TabType>('workspace')
  const [hasBranches, setHasBranches] = useState<boolean | null>(null)
  const [userRole, setUserRole] = useState<string | null>(null)
  const [workspaceId, setWorkspaceId] = useState<string | undefined>(undefined)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    Promise.all([
      fetch('/api/settings/workspace').then(res => res.json()),
      fetch('/api/me').then(res => res.json())
    ])
      .then(([workspaceData, meData]) => {
        setHasBranches(workspaceData.workspace?.hasBranches || false)
        setUserRole(meData.membership?.role || 'agent')
        setWorkspaceId(meData.membership?.workspaceId || undefined)
      })
      .catch(() => {
        setHasBranches(false)
        setUserRole('agent')
      })
      .finally(() => setLoading(false))
  }, [])

  if (loading) return (
    <div className="flex items-center justify-center min-h-[400px]">
      <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
      <span className="ml-2 text-muted-foreground">Sozlamalar yuklanmoqda...</span>
    </div>
  )

  const isAdmin = userRole === 'admin'

  const tabs = [
          { id: 'workspace', label: 'Ish maydoni', icon: Building2 },
          { id: 'pipelines', label: 'Voronkalar', icon: GitFork },
          { id: 'reminders', label: 'Eslatmalar', icon: Bell },
          ...(hasBranches ? [
            { id: 'branches', label: 'Filiallar', icon: MapPin },
            { id: 'departments', label: 'Bo\'limlar', icon: Layers },
          ] : []),
          { id: 'members', label: 'Xodimlar', icon: Users },
          { id: 'roles', label: 'Rollar', icon: Shield },
          { id: 'integrations', label: 'Messengerlar', icon: MessageSquare },
          { id: 'universities', label: 'Universitetlar', icon: GraduationCap },
          { id: 'documents', label: 'Hujjatlar', icon: FileText },
          { id: 'commissions', label: 'Komissiyalar', icon: DollarSign },
          { id: 'applications', label: 'Arizalar', icon: FileText },
          { id: 'workflows', label: 'Workflow', icon: Zap },
          { id: 'reports', label: 'Hisobotlar', icon: BarChart3 },
          { id: 'others', label: 'Boshqalar', icon: SettingsIcon },
        ] as const

  const renderContent = () => {
    if (!isAdmin && activeTab !== 'workspace') {
      return <div className="p-8 text-center text-muted-foreground">Bu bo'limga faqat adminlar kira oladi.</div>
    }

    switch (activeTab) {
      case 'workspace':
        return <GeneralSettings userRole={userRole} />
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
          <Suspense fallback={<div className="flex items-center justify-center p-12"><Loader2 className="animate-spin" /></div>}>
            <IntegrationSettingsContent workspaceId={workspaceId} />
          </Suspense>
        )
      case 'universities':
          return <UniversitiesSettings />
        case 'documents':
          return <DocumentTemplatesSettings />
        case 'commissions':
          return <CommissionsSettings />
        case 'roles':
          return <RolesSettings />
        case 'applications':
          return <ApplicationsSettings />
        case 'workflows':
          return <WorkflowBuilder />
        case 'reports':
          return <ReportBuilder />
      case 'others':
        return (
          <div className="space-y-6">
            <CustomFieldsSettings />
            <LeadSourcesSettings />
            <WebformsSettings />
            <SavedRepliesSettings />
            <WebhookSubscriptionsSettings />
          </div>
        )
      default:
        return null
    }
  }

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* Header */}
      <div className="space-y-1">
        <h1 className="text-3xl font-bold text-foreground">Sozlamalar</h1>
        <p className="text-muted-foreground">
          Ish maydoni va jamoa sozlamalari
        </p>
      </div>

      {/* Tab Navigation */}
      <div className="flex flex-wrap gap-1 p-1 bg-muted rounded-xl w-fit">
        {tabs.map((tab) => {
          const Icon = tab.icon
          const isActive = activeTab === tab.id
          
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as TabType)}
              className={cn(
                "flex items-center gap-2 px-4 py-2 text-sm font-medium transition-all rounded-lg",
                isActive 
                  ? "bg-card text-foreground shadow-sm" 
                  : "text-muted-foreground hover:text-foreground hover:bg-card/50"
              )}
            >
              <Icon className={cn("w-4 h-4", isActive ? "text-foreground" : "text-muted-foreground")} />
              {tab.label}
            </button>
          )
        })}
      </div>

      {/* Tab Content */}
      <div className="mt-6 animate-in fade-in duration-300">
        {renderContent()}
      </div>
    </div>
  )
}

export default SettingsPage
