import { CustomerProfilePage } from "@/components/customers/CustomerProfilePage"

type ContactPageProps = {
  params: Promise<{ id: string }>
}

export default async function ContactProfileRoute({ params }: ContactPageProps) {
  const { id } = await params

  return <CustomerProfilePage contactId={id} />
}
