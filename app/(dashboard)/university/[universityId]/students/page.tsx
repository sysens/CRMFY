'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { StudentDetailModal, StudentsTable, UniversityProgramsTable } from '@/components/universities'
import type { ApplicationTableRow, University } from '@/components/universities'

const PAGE_SIZE = 20

export default function UniversityStudentsPage() {
  const params = useParams()
  const router = useRouter()
  const routeUniversityId = params?.universityId
  const universityId = typeof routeUniversityId === 'string' ? routeUniversityId : null

  const [university, setUniversity] = useState<University | null>(null)
  const [applications, setApplications] = useState<ApplicationTableRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [applicationsError, setApplicationsError] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [totalApplications, setTotalApplications] = useState(0)
  const [selectedStudent, setSelectedStudent] = useState<ApplicationTableRow | null>(null)
  const [studentModalOpen, setStudentModalOpen] = useState(false)
  const requestIdRef = useRef(0)

  const fetchData = useCallback(async () => {
    if (!universityId) return

    const requestId = requestIdRef.current + 1
    requestIdRef.current = requestId
    setLoading(true)
    setError(null)
    setApplicationsError(null)

    try {
      const [universityResult, applicationsResult] = await Promise.allSettled([
        fetch(`/api/universities/${universityId}`, {
          credentials: 'include',
          cache: 'no-store',
        }),
        fetch(
          `/api/applications?universityId=${universityId}&page=${page}&limit=${PAGE_SIZE}`,
          {
            credentials: 'include',
            cache: 'no-store',
          }
        ),
      ])

      if (requestId !== requestIdRef.current) {
        return
      }

      if (universityResult.status === 'rejected') {
        throw new Error("Universitet ma'lumotlarini yuklab bo'lmadi")
      }

      const universityResponse = universityResult.value
      const universityBody = await universityResponse.json().catch(() => ({})) as {
        error?: string
        university?: University | null
      }

      if (!universityResponse.ok) {
        throw new Error(universityBody.error || "Universitet ma'lumotlarini yuklab bo'lmadi")
      }

      setUniversity(universityBody.university ?? null)

      if (applicationsResult.status === 'rejected') {
        setApplications([])
        setTotalApplications(0)
        setTotalPages(1)
        setApplicationsError("Arizalarni yuklab bo'lmadi")
        return
      }

      const applicationsResponse = applicationsResult.value
      const applicationsBody = await applicationsResponse.json().catch(() => ({})) as {
        error?: string
        applications?: ApplicationTableRow[]
        total?: number
        totalPages?: number
      }

      if (applicationsResponse.status === 403) {
        setApplications([])
        setTotalApplications(0)
        setTotalPages(1)
        setApplicationsError(
          applicationsBody.error ||
            "Talabalar ro'yxatini ko'rish uchun universities:view va applications:view huquqlari kerak"
        )
        return
      }

      if (!applicationsResponse.ok) {
        throw new Error(applicationsBody.error || "Arizalarni yuklab bo'lmadi")
      }

      setApplications(applicationsBody.applications ?? [])
      setTotalApplications(applicationsBody.total ?? 0)
      setTotalPages(applicationsBody.totalPages ?? 1)
    } catch (fetchError) {
      if (requestId !== requestIdRef.current) {
        return
      }
      setApplications([])
      setTotalApplications(0)
      setTotalPages(1)
      setUniversity(null)
      setError(
        fetchError instanceof Error
          ? fetchError.message
          : "Universitet ma'lumotlarini yuklab bo'lmadi"
      )
    } finally {
      if (requestId === requestIdRef.current) {
        setLoading(false)
      }
    }
  }, [page, universityId])

  useEffect(() => {
    void fetchData()
  }, [fetchData])

  const handleStudentClick = useCallback((application: ApplicationTableRow) => {
    setSelectedStudent(application)
    setStudentModalOpen(true)
  }, [])

  if (!universityId) {
    return (
      <div className="space-y-4">
        <Button variant="ghost" size="sm" onClick={() => router.push('/university')}>
          <ArrowLeft className="mr-2 h-4 w-4" />
          Universitetlar
        </Button>
        <p className="text-neutral-500 dark:text-neutral-400">Universitet topilmadi.</p>
      </div>
    )
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <Button variant="ghost" size="sm" onClick={() => router.push('/university')}>
          <ArrowLeft className="mr-2 h-4 w-4" />
          Universitetlar
        </Button>
        <div className="space-y-3">
          <Skeleton className="h-7 w-72" />
          <Skeleton className="h-4 w-96" />
          <div className="grid gap-3 md:grid-cols-3">
            {Array.from({ length: 3 }).map((_, index) => (
              <Skeleton key={index} className="h-24 w-full rounded-xl" />
            ))}
          </div>
          <div className="rounded-lg border bg-neutral-50 dark:bg-neutral-900 p-4 space-y-3">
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
      <div className="flex flex-wrap items-start gap-4">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => router.push('/university')}
          className="shrink-0"
        >
          <ArrowLeft className="mr-2 h-4 w-4" />
          Universitetlar
        </Button>
        <div className="space-y-1">
          <h1 className="text-2xl font-bold">
            {university?.name ? `${university.name} - talabalar va arizalar` : 'Talabalar va arizalar'}
          </h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400">
            Universitet kesimida talabalar soni va ariza tafsilotlarini kuzating.
          </p>
        </div>
      </div>

      {error ? (
        <div className="rounded-lg border border-destructive/20 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      ) : null}

      {university ? (
        <div className="grid gap-4 md:grid-cols-3">
          <div className="rounded-xl border bg-neutral-50 dark:bg-neutral-900 p-4">
            <div className="text-sm text-neutral-500 dark:text-neutral-400">Talabalar soni</div>
            <div className="mt-2 text-3xl font-semibold">{university.uniqueStudentCount ?? 0}</div>
          </div>
          <div className="rounded-xl border bg-neutral-50 dark:bg-neutral-900 p-4">
            <div className="text-sm text-neutral-500 dark:text-neutral-400">Arizalar soni</div>
            <div className="mt-2 text-3xl font-semibold">{totalApplications}</div>
          </div>
          <div className="rounded-xl border bg-neutral-50 dark:bg-neutral-900 p-4">
            <div className="text-sm text-neutral-500 dark:text-neutral-400">Shahar</div>
            <div className="mt-2 text-xl font-semibold">{university.city || '-'}</div>
          </div>
        </div>
      ) : null}

      <Tabs defaultValue="students" className="w-full">
        <TabsList>
          <TabsTrigger value="students">
            Talabalar va arizalar
            <span className="ml-2 rounded-md bg-neutral-200 px-1.5 text-[10px] font-bold text-neutral-700 dark:bg-neutral-700 dark:text-neutral-200">
              {totalApplications}
            </span>
          </TabsTrigger>
          <TabsTrigger value="programs">
            Dasturlar
            {university?.programs ? (
              <span className="ml-2 rounded-md bg-neutral-200 px-1.5 text-[10px] font-bold text-neutral-700 dark:bg-neutral-700 dark:text-neutral-200">
                {university.programs.length}
              </span>
            ) : null}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="students" className="mt-4">
          {applicationsError ? (
            <div className="rounded-lg border border-border bg-neutral-200/30 dark:bg-neutral-800/30 px-4 py-3 text-sm text-neutral-500 dark:text-neutral-400">
              {applicationsError}
            </div>
          ) : (
            <div className="rounded-lg border bg-neutral-50 dark:bg-neutral-900">
              <div className="p-4">
                {applications.length === 0 ? (
                  <div className="py-12 text-center text-neutral-500 dark:text-neutral-400">
                    Bu universitet bo&apos;yicha arizalar topilmadi.
                  </div>
                ) : (
                  <StudentsTable applications={applications} onStudentClick={handleStudentClick} />
                )}
              </div>

              {totalPages > 1 ? (
                <div className="flex items-center justify-between border-t px-4 py-3">
                  <div className="text-sm text-neutral-500 dark:text-neutral-400">
                    Sahifa {page} / {totalPages}
                  </div>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={page <= 1}
                      onClick={() => setPage((current) => Math.max(1, current - 1))}
                    >
                      Oldingi
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={page >= totalPages}
                      onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
                    >
                      Keyingi
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </TabsContent>

        <TabsContent value="programs" className="mt-4">
          {university ? (
            <UniversityProgramsTable
              university={university}
              onApply={() => router.push(`/leads?universityId=${university.id}`)}
            />
          ) : (
            <div className="rounded-lg border bg-neutral-50 px-4 py-10 text-center text-sm text-neutral-500 dark:bg-neutral-900 dark:text-neutral-400">
              Universitet ma&apos;lumotlari hali yuklanmoqda...
            </div>
          )}
        </TabsContent>
      </Tabs>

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
