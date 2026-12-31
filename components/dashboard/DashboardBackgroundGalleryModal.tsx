"use client"

import { Images, Loader2 } from "lucide-react"
import { useCallback, useMemo, useState } from "react"
import { toast } from "sonner"
import useSWR, { useSWRConfig } from "swr"

import { DashboardGalleryUpload } from "@/components/dashboard/DashboardGalleryUpload"
import { KineticBackgroundGallery } from "@/components/dashboard/KineticBackgroundGallery"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { api } from "@/lib/client/api"
import type { DashboardBackgroundImage } from "@/lib/types/api"
import type { FileWithPreview } from "@/hooks/use-file-upload"

const ACCEPTED_BACKGROUND_IMAGES = "image/jpeg,image/png,.jpg,.jpeg,.png"
const MAX_GALLERY_IMAGES = 60
const MAX_UPLOAD_FILES = 8
const MAX_UPLOAD_SIZE_BYTES = 10 * 1024 * 1024

interface DashboardGalleryConfig {
  backgroundImageUrl?: string | null
  backgroundGalleryImages?: DashboardBackgroundImage[]
}

interface DashboardGalleryMeResponse {
  user?: {
    dashboardConfig?: DashboardGalleryConfig | null
  }
}

interface DashboardGalleryPatchResponse {
  user?: {
    dashboardConfig?: DashboardGalleryConfig | null
  }
}

interface UploadableImageFile {
  file: File
  type: DashboardBackgroundImage["type"]
}

function resolveSupportedImageType(file: File): DashboardBackgroundImage["type"] | null {
  if (file.type === "image/jpeg" || file.type === "image/png") {
    return file.type
  }

  const normalizedName = file.name.toLowerCase()
  if (normalizedName.endsWith(".jpg") || normalizedName.endsWith(".jpeg")) {
    return "image/jpeg"
  }
  if (normalizedName.endsWith(".png")) {
    return "image/png"
  }
  return null
}

function createGalleryImage(uploadable: UploadableImageFile, url: string): DashboardBackgroundImage {
  const id =
    typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`

  return {
    id,
    name: uploadable.file.name,
    size: uploadable.file.size,
    type: uploadable.type,
    url,
    uploadedAt: new Date().toISOString(),
  }
}

export function DashboardBackgroundGalleryModal() {
  const [uploading, setUploading] = useState(false)
  const [savingImageId, setSavingImageId] = useState<string | null>(null)
  const [resetUploadToken, setResetUploadToken] = useState(0)
  const { mutate: globalMutate } = useSWRConfig()

  const { data, error, mutate } = useSWR<DashboardGalleryMeResponse, Error>(
    "/api/me",
    (url: string) => api.request<DashboardGalleryMeResponse>(url),
    { revalidateOnFocus: false }
  )

  const dashboardConfig = data?.user?.dashboardConfig
  const selectedUrl = dashboardConfig?.backgroundImageUrl?.trim() || null
  const galleryImages = useMemo(
    () => dashboardConfig?.backgroundGalleryImages ?? [],
    [dashboardConfig?.backgroundGalleryImages]
  )
  const working = uploading || savingImageId !== null

  const saveDashboardConfig = useCallback(
    async (nextConfig: DashboardGalleryConfig) => {
      const response = await api.request<DashboardGalleryPatchResponse>("/api/me", {
        method: "PATCH",
        body: JSON.stringify({ dashboardConfig: nextConfig }),
      })
      const responseConfig = response.user?.dashboardConfig ?? nextConfig

      await mutate(
        (current) => {
          if (!current?.user) {
            return current
          }
          return {
            ...current,
            user: {
              ...current.user,
              dashboardConfig: {
                ...(current.user.dashboardConfig ?? {}),
                ...responseConfig,
              },
            },
          }
        },
        { revalidate: false }
      )
      // Global SWR cache ni ham yangilash — AuthenticatedShapeGridBackground uchun
      await globalMutate("/api/me")
      window.dispatchEvent(new CustomEvent("crm:profile-updated"))
      return responseConfig
    },
    [globalMutate, mutate]
  )

  const handleFilesAdded = useCallback(
    async (fileItems: FileWithPreview[]) => {
      const files = fileItems
        .map((fileItem) => fileItem.file)
        .filter((file): file is File => file instanceof File)

      const imageFiles = files
        .map((file) => {
          const type = resolveSupportedImageType(file)
          return type ? { file, type } : null
        })
        .filter((file): file is UploadableImageFile => file !== null)
      if (imageFiles.length === 0) {
        toast.error("Faqat JPG yoki PNG rasm yuklash mumkin")
        setResetUploadToken((value) => value + 1)
        return
      }

      setUploading(true)
      try {
        const uploadedImages: DashboardBackgroundImage[] = []
        const failedNames: string[] = []
        let failureReason = ""
        for (const uploadable of imageFiles) {
          try {
            const uploaded = await api.upload.file(uploadable.file)
            uploadedImages.push(createGalleryImage(uploadable, uploaded.url))
          } catch (uploadError) {
            failedNames.push(uploadable.file.name)
            failureReason = uploadError instanceof Error ? uploadError.message : "Rasm yuklashda xatolik yuz berdi"
          }
        }

        if (failedNames.length > 0) {
          toast.error(`Yuklanmadi: ${failedNames.join(", ")}`, { description: failureReason })
        }
        if (uploadedImages.length === 0) {
          return
        }

        const uploadedUrls = new Set(uploadedImages.map((image) => image.url))
        const nextGalleryImages = [
          ...uploadedImages,
          ...galleryImages.filter((image) => !uploadedUrls.has(image.url)),
        ].slice(0, MAX_GALLERY_IMAGES)

        await saveDashboardConfig({
          backgroundImageUrl: uploadedImages[0]?.url ?? selectedUrl,
          backgroundGalleryImages: nextGalleryImages,
        })
        toast.success("Rasm galereyaga saqlandi")
      } catch (saveError) {
        const message = saveError instanceof Error ? saveError.message : "Rasmni galereyaga saqlab bo'lmadi"
        toast.error(message)
      } finally {
        // Xatoda ham tozalanadi: aks holda qayta tanlangan rasm "ro'yxatda bor" deb yuklanmay qoladi
        setResetUploadToken((value) => value + 1)
        setUploading(false)
      }
    },
    [galleryImages, saveDashboardConfig, selectedUrl]
  )

  const handleSelect = useCallback(
    async (image: DashboardBackgroundImage) => {
      if (selectedUrl === image.url) {
        return
      }

      setSavingImageId(image.id)
      try {
        await saveDashboardConfig({ backgroundImageUrl: image.url })
        toast.success("Ish stoli foni yangilandi")
      } catch (selectError) {
        const message = selectError instanceof Error ? selectError.message : "Ish stoli fonini yangilab bo'lmadi"
        toast.error(message)
      } finally {
        setSavingImageId(null)
      }
    },
    [saveDashboardConfig, selectedUrl]
  )

  const handleRemove = useCallback(
    async (image: DashboardBackgroundImage) => {
      setSavingImageId(image.id)
      try {
        const nextGalleryImages = galleryImages.filter((item) => item.id !== image.id)
        await saveDashboardConfig({
          backgroundImageUrl: selectedUrl === image.url ? null : selectedUrl,
          backgroundGalleryImages: nextGalleryImages,
        })
        toast.success("Rasm galereyadan olib tashlandi")
      } catch (removeError) {
        const message = removeError instanceof Error ? removeError.message : "Rasmni o'chirib bo'lmadi"
        toast.error(message)
      } finally {
        setSavingImageId(null)
      }
    },
    [galleryImages, saveDashboardConfig, selectedUrl]
  )

  const handleClearBackground = useCallback(async () => {
    if (!selectedUrl) {
      return
    }

    setSavingImageId("clear-background")
    try {
      await saveDashboardConfig({ backgroundImageUrl: null })
      toast.success("Ish stoli foni tozalandi")
    } catch (clearError) {
      const message = clearError instanceof Error ? clearError.message : "Ish stoli fonini tozalab bo'lmadi"
      toast.error(message)
    } finally {
      setSavingImageId(null)
    }
  }, [saveDashboardConfig, selectedUrl])

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="h-9 rounded-xl border-border/70 bg-neutral-50 dark:bg-neutral-900/65 font-bold shadow-sm backdrop-blur-xl hover:bg-neutral-50/75 dark:hover:bg-neutral-800/80"
        >
          <Images className="h-4 w-4" />
          Galereya
        </Button>
      </DialogTrigger>

      <DialogContent className="flex max-h-[90vh] min-h-[min(580px,90vh)] max-w-[980px] flex-col gap-5 overflow-hidden p-5 md:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 pr-8">
          <div className="min-w-0">
            <DialogTitle className="truncate font-black leading-tight tracking-tight">Ish stoli galereyasi</DialogTitle>
            <DialogDescription>{galleryImages.length}/{MAX_GALLERY_IMAGES} rasm</DialogDescription>
          </div>

          {selectedUrl ? (
            <Button type="button" variant="outline" size="sm" onClick={() => void handleClearBackground()} disabled={working}>
              {savingImageId === "clear-background" ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Fonni tozalash
            </Button>
          ) : null}
        </div>

        <DashboardGalleryUpload
          accept={ACCEPTED_BACKGROUND_IMAGES}
          // Saqlash butun ro'yxatni almashtiradi: ro'yxat yuklanmasdan yuborilsa, eski rasmlar o'chib ketadi
          disabled={working || !data?.user}
          maxFiles={MAX_UPLOAD_FILES}
          maxSize={MAX_UPLOAD_SIZE_BYTES}
          onFilesAdded={handleFilesAdded}
          resetToken={resetUploadToken}
          uploading={uploading}
        />

        {error ? (
          <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
            Galereya ma'lumotlarini yuklab bo'lmadi
          </div>
        ) : (
          <KineticBackgroundGallery
            images={galleryImages}
            onRemove={handleRemove}
            onSelect={handleSelect}
            selectedUrl={selectedUrl}
            working={working}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
