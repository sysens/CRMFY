"use client"

import { useEffect, useState } from "react"
import { FileText, Phone, UserRound } from "lucide-react"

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
  const [profile, setProfile] = useState<CustomerProfile | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true

    async function loadProfile() {
      setLoading(true)
      setError(null)

      const response = await fetch(`/api/contacts/${contactId}/profile`, {
        credentials: "include",
        cache: "no-store",
      })
      const body = (await response.json().catch(() => ({ error: "Mijoz profilini o'qib bo'lmadi" }))) as CustomerProfileResponse

      if (!alive) return

      if (!response.ok || !body.profile) {
        setProfile(null)
        setError(body.error || "Mijoz profili topilmadi")
        setLoading(false)
        return
      }

      setProfile(body.profile)
      setLoading(false)
    }

    void loadProfile()

    return () => {
      alive = false
    }
  }, [contactId])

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
        <Button variant="outline" onClick={() => window.history.back()}>
          Orqaga
        </Button>
      </div>
    </div>
  )
}
