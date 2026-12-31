"use client"

import { toast } from "sonner"

import { siteFileUrl } from "@/lib/client/file-url"

/** Yuklangan fayllar CDN domenida turadi, brauzer uni u yerdan yuklab ham, chop ham eta olmaydi: o'z serverimiz orqali o'qiladi */
function resolveFileUrl(url: string): URL {
  const target = new URL(siteFileUrl(url), window.location.origin)
  if (!target.pathname.startsWith("/uploads/")) return target
  const key = encodeURIComponent(target.pathname.slice(1))
  return new URL(`/api/media/storage?key=${key}`, window.location.origin)
}

export function downloadFile(url: string, fileName?: string): void {
  const target = resolveFileUrl(url)
  const anchor = document.createElement("a")
  anchor.href = target.href
  anchor.download = fileName || new URL(url, window.location.origin).pathname.split("/").pop() || ""
  if (target.origin !== window.location.origin) {
    // Boshqa domendagi faylni brauzer yuklab olmaydi, ochadi: sahifamiz o'rniga emas, yangi oynada
    anchor.target = "_blank"
    anchor.rel = "noopener noreferrer"
  }

  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
}

const PRINT_FAILED_MESSAGE = "Faylni chop etib bo'lmadi. Uni yuklab olib, chop eting."

let removePreviousPrintFrame: (() => void) | null = null

/** PDF va rasmlarni chop etish oynasini ochadi; boshqa turdagi fayllarni brauzer chop eta olmaydi. */
export async function printFile(url: string, title = "Fayl"): Promise<void> {
  const target = resolveFileUrl(url)
  if (target.origin !== window.location.origin) {
    // Boshqa domendagi faylni o'qib bo'lmaydi: yangi oynada ochiladi, u yerdan Ctrl+P bilan chop etiladi
    if (target.protocol === "https:" || target.protocol === "http:") {
      window.open(target.href, "_blank", "noopener,noreferrer")
    } else {
      toast.error(PRINT_FAILED_MESSAGE)
    }
    return
  }

  let blob: Blob
  try {
    const response = await fetch(target.href, { credentials: "include" })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    blob = await response.blob()
  } catch (error) {
    console.error("Failed to load file for printing:", error)
    toast.error(PRINT_FAILED_MESSAGE)
    return
  }

  const isImage = blob.type.startsWith("image/")
  if (!isImage && !blob.type.startsWith("application/pdf")) {
    toast.error("Faqat PDF va rasmlarni chop etish mumkin. Bu faylni yuklab olib oching.")
    return
  }

  // Sahifalarimizni iframe'ga qo'yish taqiqlangan (X-Frame-Options: DENY), shuning uchun fayl blob orqali ochiladi.
  const objectUrl = URL.createObjectURL(blob)
  const frame = document.createElement("iframe")
  frame.title = title
  frame.style.cssText = "position:fixed;width:0;height:0;border:0;visibility:hidden"

  const print = () => {
    frame.contentWindow?.focus()
    frame.contentWindow?.print()
  }
  frame.onload = () => {
    if (!isImage) {
      print()
      return
    }
    const frameDocument = frame.contentDocument
    if (!frameDocument) return
    frameDocument.title = title
    const image = frameDocument.createElement("img")
    image.style.maxWidth = "100%"
    image.onload = print
    image.onerror = () => toast.error(PRINT_FAILED_MESSAGE)
    image.src = objectUrl
    frameDocument.body.replaceChildren(image)
  }
  if (!isImage) frame.src = objectUrl

  // Chop etish oynasi qachon yopilishi PDF uchun bilinmaydi, shuning uchun eski iframe keyingi safar olib tashlanadi
  removePreviousPrintFrame?.()
  removePreviousPrintFrame = () => {
    frame.remove()
    URL.revokeObjectURL(objectUrl)
  }
  document.body.appendChild(frame)
}
