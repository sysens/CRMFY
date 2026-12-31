"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { FileText, Phone, UserRound } from "lucide-react"
import { toast } from "sonner"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { CustomerDocumentsTab } from "@/components/customers/CustomerDocumentsTab"
import { CustomerCallsTab } from "@/components/customers/CustomerCallsTab"
import { CustomerMainTab } from "@/components/customers/CustomerMainTab"
import { CustomerProfileHeader } from "@/components/customers/CustomerProfileHeader"
import type { CustomerProfile } from "@/lib/types/customer-profile"

type CustomerProfileResponse = {
  profile?: CustomerProfile
  error?: string
}

function CustomerProfileSkeleton() {
  return (
    <div className="mx-auto max-w-7xl space-y-4 pb-8">
      <Skeleton className="h-32 rounded-xl" />
      <Skeleton className="h-9 w-52 rounded-md" />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <Skeleton className="h-96 rounded-xl" />
        <Skeleton className="h-80 rounded-xl" />
      </div>
    </div>
  )
}

export function CustomerProfilePage({ contactId }: { contactId: string }) {
  const router = useRouter()
  // Sahifa yangi oynada ochilgan bo'lsa qaytadigan joy yo'q
  const goBack = () => (window.history.length > 1 ? router.back() : router.push("/contacts"))
  const [profile, setProfile] = useState<CustomerProfile | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let alive = true

    async function loadProfile() {
      setLoading(true)
      setError(null)

      try {
        const response = await fetch(`/api/contacts/${encodeURIComponent(contactId)}/profile`, {
          credentials: "include",
          cache: "no-store",
        })
        const body = (await response.json().catch(() => ({ error: "Mijoz profilini o'qib bo'lmadi" }))) as CustomerProfileResponse

        if (!alive) return

        if (!response.ok || !body.profile) {
          setProfile(null)
          setError(
            response.status === 403
              ? "Bu mijoz profilini ko'rish uchun ruxsat yo'q"
              : body.error || "Mijoz profili topilmadi"
          )
          return
        }

        setProfile(body.profile)
      } catch {
        // Tarmoq xatosi va h.k. — unhandled rejection o'rniga xato holatini ko'rsatamiz
        if (!alive) return
        setProfile(null)
        setError("Mijoz profilini yuklashda xatolik yuz berdi. Internet aloqasini tekshirib, qayta urinib ko'ring.")
        toast.error("Mijoz profilini yuklashda xatolik yuz berdi")
      } finally {
        if (alive) setLoading(false)
      }
    }

    void loadProfile()

    return () => {
      alive = false
    }
  }, [contactId, reloadKey])

  if (loading) {
    return <CustomerProfileSkeleton />
  }

  if (error || !profile) {
    return (
      <div className="mx-auto max-w-4xl pb-8">
        <Alert variant="destructive">
          <AlertTitle>Mijoz profili ochilmadi</AlertTitle>
          <AlertDescription>{error || "Ma'lumot topilmadi"}</AlertDescription>
        </Alert>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="outline" onClick={goBack}>
            Orqaga
          </Button>
          <Button onClick={() => setReloadKey((current) => current + 1)}>
            Qayta urinish
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-7xl space-y-4 pb-8">
      <CustomerProfileHeader profile={profile} />

      <Tabs defaultValue="main" className="gap-4">
        <TabsList className="w-full justify-start rounded-md bg-neutral-200 p-1 dark:bg-neutral-800 sm:w-fit">
          <TabsTrigger value="main" className="min-w-32">
            <UserRound className="h-4 w-4" />
            Asosiy
          </TabsTrigger>
          <TabsTrigger value="documents" className="min-w-32">
            <FileText className="h-4 w-4" />
            Hujjatlar
          </TabsTrigger>
          <TabsTrigger value="calls" className="min-w-32">
            <Phone className="h-4 w-4" />
            Qo'ng'iroqlar
          </TabsTrigger>
        </TabsList>
        <TabsContent value="main">
          <CustomerMainTab profile={profile} />
        </TabsContent>
        <TabsContent value="documents">
          <CustomerDocumentsTab profile={profile} />
        </TabsContent>
        <TabsContent value="calls">
          <CustomerCallsTab profile={profile} />
        </TabsContent>
      </Tabs>

      <div className="flex justify-end">
        <Button variant="outline" onClick={goBack}>
          Orqaga
        </Button>
      </div>
    </div>
  )
}
