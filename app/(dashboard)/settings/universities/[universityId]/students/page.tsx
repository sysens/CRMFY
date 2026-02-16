'use client'

import { useState, useEffect, useCallback } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { StudentsTable, StudentDetailModal } from '@/components/universities'
import type { ApplicationTableRow } from '@/components/universities'

export default function UniversityStudentsPage() {
  const params = useParams()
  const router = useRouter()
  const universityId = typeof params.universityId === 'string' ? params.universityId : null

  const [universityName, setUniversityName] = useState<string | null>(null)
  const [applications, setApplications] = useState<ApplicationTableRow[]>([])
  const [loading, setLoading] = useState(true)
  const [selectedStudent, setSelectedStudent] = useState<ApplicationTableRow | null>(null)
  const [studentModalOpen, setStudentModalOpen] = useState(false)

  const fetchData = useCallback(async () => {
    if (!universityId) return
    setLoading(true)
    try {
      const [uniRes, appRes] = await Promise.all([
        fetch(`/api/universities/${universityId}`),
        fetch(`/api/applications?universityId=${universityId}&limit=100`),
      ])
      const uniData = await uniRes.json()
      const appData = await appRes.json()
      setUniversityName(uniData.university?.name ?? null)
      setApplications(appData.applications ?? [])
    } catch {
      setUniversityName(null)
      setApplications([])
    } finally {
      setLoading(false)
    }
  }, [universityId])

  useEffect(() => {
    fetchData()
  }, [fetchData])

  const handleStudentClick = useCallback((application: ApplicationTableRow) => {
    setSelectedStudent(application)
    setStudentModalOpen(true)
  }, [])

  if (!universityId) {
    return (
      <div className="space-y-4">
        <Button variant="ghost" size="sm" onClick={() => router.push('/settings/universities')}>
          <ArrowLeft className="h-4 w-4 mr-2" />
          Universitetlar
        </Button>
        <p className="text-muted-foreground">Universitet topilmadi.</p>
      </div>
    )
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <Button variant="ghost" size="sm" onClick={() => router.push('/settings/universities')}>
          <ArrowLeft className="h-4 w-4 mr-2" />
          Universitetlar
        </Button>
        <div className="space-y-3">
          <Skeleton className="h-7 w-72" />
          <Skeleton className="h-4 w-96" />
          <div className="rounded-lg border bg-card p-4 space-y-3">
            {Array.from({ length: 6 }).map((_, index) => (
              <Skeleton key={index} className="h-12 w-full" />
            ))}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => router.push('/settings/universities')}
          className="shrink-0"
        >
          <ArrowLeft className="h-4 w-4 mr-2" />
          Universitetlar
        </Button>
        <div>
          <h1 className="text-2xl font-bold">
            {universityName ? `${universityName} - o'quvchilar` : "O'quvchilar"}
          </h1>
          <p className="text-muted-foreground text-sm">
            Bu universitet bo&apos;yicha ariza topshirgan o&apos;quvchilar ro&apos;yxati
          </p>
        </div>
      </div>

      <div className="rounded-lg border bg-card">
        <div className="p-4">
          {applications.length === 0 ? (
            <div className="py-12 text-center text-muted-foreground">
              Bu universitet bo&apos;yicha o&apos;quvchilar topilmadi
            </div>
          ) : (
            <StudentsTable applications={applications} onStudentClick={handleStudentClick} />
          )}
        </div>
      </div>

      <StudentDetailModal
        application={selectedStudent}
        open={studentModalOpen}
        onOpenChange={(open) => {
          setStudentModalOpen(open)
          if (!open) setSelectedStudent(null)
        }}
      />
    </div>
  )
}
