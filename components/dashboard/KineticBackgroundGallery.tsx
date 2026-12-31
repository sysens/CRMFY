"use client"

import { Check, Trash2 } from "lucide-react"
import Image from "next/image"
import {
  motion,
  useScroll,
  useSpring,
  useTransform,
  useVelocity,
  type MotionValue,
} from "motion/react"
import { useRef } from "react"

import { Button } from "@/components/ui/button"
import { siteFileUrl } from "@/lib/client/file-url"
import { cn } from "@/lib/utils"
import type { DashboardBackgroundImage } from "@/lib/types/api"

interface KineticBackgroundGalleryProps {
  images: DashboardBackgroundImage[]
  onRemove: (image: DashboardBackgroundImage) => void
  onSelect: (image: DashboardBackgroundImage) => void
  selectedUrl: string | null
  working: boolean
}

interface KineticGridItemProps {
  image: DashboardBackgroundImage
  index: number
  onRemove: (image: DashboardBackgroundImage) => void
  onSelect: (image: DashboardBackgroundImage) => void
  scrollVelocity: MotionValue<number>
  selected: boolean
  working: boolean
}

function KineticGridItem({
  image,
  index,
  onRemove,
  onSelect,
  scrollVelocity,
  selected,
  working,
}: KineticGridItemProps) {
  const smoothedVelocity = useSpring(scrollVelocity, {
    mass: 0.1,
    stiffness: 80,
    damping: 40,
  })
  const skew = useTransform(smoothedVelocity, [-1500, 0, 1500], [-15, 0, 15])

  return (
    <motion.div
      animate={{ opacity: 1, y: 0, scale: 1 }}
      className="group relative h-56 w-full overflow-hidden rounded-lg border border-border/70 bg-neutral-200 dark:bg-neutral-800"
      initial={{ opacity: 0, y: 14, scale: 0.97 }}
      style={{ skewX: skew }}
      transition={{ duration: 0.28, delay: Math.min(index * 0.035, 0.24), ease: [0.22, 1, 0.36, 1] }}
    >
      <button
        type="button"
        className="absolute inset-0 z-10 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => onSelect(image)}
        disabled={working}
        aria-label={`${image.name} rasmini dashboard foni qilish`}
      >
        <Image
          src={siteFileUrl(image.url)}
          alt={image.name}
          fill
          sizes="(min-width: 1024px) 30vw, (min-width: 640px) 45vw, 90vw"
          unoptimized
          className="absolute inset-0 h-full w-full object-cover"
          style={{ transform: "scale(1.15)" }}
        />
        <span
          className={cn(
            "absolute inset-0 transition-colors",
            selected ? "bg-primary/20 ring-2 ring-inset ring-primary" : "bg-neutral-950/0 group-hover:bg-neutral-950/15"
          )}
        />
        <span className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-neutral-950/45 px-3 py-2 text-xs font-semibold text-white backdrop-blur-sm">
          <span className="min-w-0 truncate">{image.name}</span>
          {selected ? <Check className="h-4 w-4 shrink-0" /> : null}
        </span>
      </button>

      <Button
        type="button"
        variant="outline"
        size="icon-sm"
        onClick={() => onRemove(image)}
        disabled={working}
        aria-label={`${image.name} rasmini galereyadan o'chirish`}
        className="absolute right-2 top-2 z-20 h-8 w-8 rounded-full border-white/40 bg-neutral-950/45 text-white opacity-0 shadow-md backdrop-blur-sm transition-opacity hover:bg-neutral-950/60 hover:text-white group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
      >
        <Trash2 className="h-4 w-4" />
      </Button>
    </motion.div>
  )
}

export function KineticBackgroundGallery({
  images,
  onRemove,
  onSelect,
  selectedUrl,
  working,
}: KineticBackgroundGalleryProps) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const { scrollY } = useScroll({ container: scrollRef })
  const scrollVelocity = useVelocity(scrollY)

  if (images.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-border/70 bg-neutral-200/30 dark:bg-neutral-800/30 px-4 text-center text-sm text-neutral-500 dark:text-neutral-400">
        Hali galereyaga rasm yuklanmagan
      </div>
    )
  }

  return (
    <div ref={scrollRef} className="max-h-[48vh] overflow-y-auto pr-2">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {images.map((image, index) => (
          <KineticGridItem
            key={image.id}
            image={image}
            index={index}
            onRemove={onRemove}
            onSelect={onSelect}
            scrollVelocity={scrollVelocity}
            selected={selectedUrl === image.url}
            working={working}
          />
        ))}
      </div>
    </div>
  )
}
