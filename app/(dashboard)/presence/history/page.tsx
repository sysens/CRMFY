import { PresenceHistoryPage } from '@/components/presence/PresenceHistoryPage'
import { canOpenDashboardResource, PermissionDeniedCard } from '../../_lib/dashboard-permissions'

export default async function PresenceHistoryRoute() {
  if (!(await canOpenDashboardResource('members'))) {
    return <PermissionDeniedCard title="Ish vaqti tarixi" />
  }

  return <PresenceHistoryPage />
}
