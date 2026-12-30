"use client"

import Image from "next/image"
import { BiSolidDashboard } from "react-icons/bi"
import CardSwap, { Card as CardSwapCard } from "@/components/CardSwap"

const previewCards = [
  { title: "Dashboard", src: "/dashboard.png", alt: "Dashboard preview" },
  { title: "Bitimlar", src: "/deals.png", alt: "Deals preview" },
  { title: "Kontaktlar", src: "/contacts.png", alt: "Contacts preview" },
] as const

export default function HeroPreviewSwap() {
  return (
    <div className="relative flex min-h-120 w-full items-center justify-center overflow-visible">
      <div className="relative flex min-h-110 w-full max-w-125 justify-center">
        <CardSwap
          width={500}
          height={420}
          delay={4200}
          cardDistance={24}
          verticalDistance={18}
          skewAmount={1}
          easing="linear"
          containerClassName="!relative !top-auto !right-auto !translate-x-0 !translate-y-0 shrink-0 max-[768px]:!scale-90 max-[480px]:!scale-[0.78]"
        >
          {previewCards.map((preview) => (
            <CardSwapCard
              key={preview.title}
              customClass="!rounded-3xl !border-border/70 !bg-neutral-50/85 dark:!bg-neutral-900/85 shadow-xl shadow-black/5 dark:shadow-black/20"
            >
              <div className="flex items-center gap-2 border-b border-border/70 px-4 py-3 text-sm font-semibold text-neutral-950 dark:text-neutral-50">
                <BiSolidDashboard className="size-4 text-orange-500" />
                <span>{preview.title}</span>
              </div>
              <div className="relative flex-1 bg-neutral-200/30 dark:bg-neutral-800/30">
                <Image
                  src={preview.src}
                  alt={preview.alt}
                  fill
                  className="object-contain p-2"
                  sizes="(max-width: 768px) 320px, 500px"
                  quality={100}
                  priority={preview.title === "Dashboard"}
                />
              </div>
            </CardSwapCard>
          ))}
        </CardSwap>
      </div>
    </div>
  )
}
