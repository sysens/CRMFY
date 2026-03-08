import { redirect } from 'next/navigation'

interface LegacyUniversityStudentsPageProps {
  params: Promise<{
    universityId: string
  }>
}

export default async function LegacyUniversityStudentsPage({
  params,
}: LegacyUniversityStudentsPageProps) {
  const { universityId } = await params
  redirect(`/university/${universityId}/students`)
}
