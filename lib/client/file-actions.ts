"use client"

import { toast } from "sonner"

export function downloadFile(url: string, fileName?: string): void {
  const anchor = document.createElement("a")
  anchor.href = url
  anchor.target = "_blank"
  anchor.rel = "noopener noreferrer"
  if (fileName) {
    anchor.download = fileName
  }

  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
}

const PRINT_FAILED_MESSAGE = "Faylni chop etib bo'lmadi. Uni yuklab olib, chop eting."

let removePreviousPrintFrame: (() => void) | null = null

/** PDF va rasmlarni chop etish oynasini ochadi; boshqa turdagi fayllarni brauzer chop eta olmaydi. */
export async function printFile(url: string, title = "Fayl"): Promise<void> {
  let target = new URL(url, window.location.origin)
  if (target.pathname.startsWith("/uploads/")) {
    // Yuklangan fayllar CDN domenida turadi, brauzer uni u yerdan chop eta olmaydi: o'z serverimiz orqali o'qiladi
    const key = encodeURIComponent(target.pathname.slice(1))
    target = new URL(`/api/media/storage?key=${key}`, window.location.origin)
  }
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
