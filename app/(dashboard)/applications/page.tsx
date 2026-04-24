import { ApplicationBoard } from '@/components/applications/ApplicationBoard'
import { canOpenDashboardResource, PermissionDeniedCard } from '../_lib/dashboard-permissions'

export default async function ApplicationsPage() {
  if (!(await canOpenDashboardResource('applications'))) {
    return <PermissionDeniedCard title="Hujjatlar" />
  }

  return <ApplicationBoard />
}
