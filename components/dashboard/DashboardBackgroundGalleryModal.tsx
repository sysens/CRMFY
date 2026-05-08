"use client"

import { Images, Loader2 } from "lucide-react"
import { useCallback, useMemo, useState } from "react"
import { toast } from "sonner"
import useSWR, { useSWRConfig } from "swr"

import { DashboardGalleryUpload } from "@/components/dashboard/DashboardGalleryUpload"
import { KineticBackgroundGallery } from "@/components/dashboard/KineticBackgroundGallery"
import { Button, buttonVariants } from "@/components/ui/button"
import { Modal, ModalBody, ModalContent, ModalTrigger } from "@/components/ui/animated-modal"
import { api } from "@/lib/client/api"
import { cn } from "@/lib/utils"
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
        for (const uploadable of imageFiles) {
          const uploaded = await api.upload.file(uploadable.file)
          uploadedImages.push(createGalleryImage(uploadable, uploaded.url))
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
        setResetUploadToken((value) => value + 1)
        toast.success("Rasm galleryga saqlandi")
      } catch (uploadError) {
        const message = uploadError instanceof Error ? uploadError.message : "Rasm yuklashda xatolik yuz berdi"
        toast.error(message)
      } finally {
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
        toast.success("Dashboard foni yangilandi")
      } catch (selectError) {
        const message = selectError instanceof Error ? selectError.message : "Dashboard fonini yangilab bo'lmadi"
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
        toast.success("Rasm gallerydan olib tashlandi")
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
      toast.success("Dashboard foni tozalandi")
    } catch (clearError) {
      const message = clearError instanceof Error ? clearError.message : "Dashboard fonini tozalab bo'lmadi"
      toast.error(message)
    } finally {
      setSavingImageId(null)
    }
  }, [saveDashboardConfig, selectedUrl])

  return (
    <Modal>
      <ModalTrigger
        className={cn(
          buttonVariants({ variant: "outline", size: "sm" }),
          "h-9 rounded-xl border-border/70 bg-neutral-50 dark:bg-neutral-900/65 font-bold shadow-sm backdrop-blur-xl hover:bg-neutral-50/75 dark:bg-neutral-900/60"
        )}
      >
        <Images className="h-4 w-4" />
        Galareya
      </ModalTrigger>

      <ModalBody className="w-[min(96vw,980px)] min-h-[580px] md:max-w-[980px]">
        <ModalContent className="gap-5 p-5 md:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 pr-8">
            <div className="min-w-0">
              <h2 className="truncate text-lg font-black tracking-tight text-neutral-950 dark:text-neutral-50">Dashboard galareyasi</h2>
              <p className="text-sm text-neutral-500 dark:text-neutral-400">{galleryImages.length}/{MAX_GALLERY_IMAGES} rasm</p>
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
            disabled={working}
            maxFiles={MAX_UPLOAD_FILES}
            maxSize={MAX_UPLOAD_SIZE_BYTES}
            onFilesAdded={handleFilesAdded}
            resetToken={resetUploadToken}
            uploading={uploading}
          />

          {error ? (
            <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
              Gallery ma'lumotlarini yuklab bo'lmadi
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
        </ModalContent>
      </ModalBody>
    </Modal>
  )
}
