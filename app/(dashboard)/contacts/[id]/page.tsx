import { CustomerProfilePage } from "@/components/customers/CustomerProfilePage"
import { canOpenDashboardResource, PermissionDeniedCard } from "../../_lib/dashboard-permissions"

type ContactPageProps = {
  params: Promise<{ id: string }>
}

export default async function ContactProfileRoute({ params }: ContactPageProps) {
  if (!(await canOpenDashboardResource("contacts"))) {
    return <PermissionDeniedCard title="Kontaktlar" />
  }

  const { id } = await params

  return <CustomerProfilePage contactId={id} />
}
