import { ContactsList } from '@/components/contacts/ContactsList'
import { canOpenDashboardResource, PermissionDeniedCard } from '../_lib/dashboard-permissions'

export default async function ContactsPage() {
  if (!(await canOpenDashboardResource('contacts'))) {
    return <PermissionDeniedCard title="Kontaktlar" />
  }

  return <ContactsList />
}
