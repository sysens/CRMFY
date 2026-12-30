import { InboxPage } from '@/components/InboxPage'
import { canOpenDashboardResource, PermissionDeniedCard } from '../_lib/dashboard-permissions'

export default async function Inbox() {
  if (!(await canOpenDashboardResource('inbox'))) {
    return <PermissionDeniedCard title="Xabarlar" />
  }

  return <InboxPage />
}
