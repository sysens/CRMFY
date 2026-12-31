import DashboardPage from '@/components/DashboardPage'
import { canOpenDashboardResource } from '../_lib/dashboard-permissions'

export default async function HomePage() {
  return <DashboardPage canOpenDeals={await canOpenDashboardResource('deals')} />
}
