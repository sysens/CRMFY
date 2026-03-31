import { afterEach, describe, expect, it, vi } from "vitest"

import { scanFile } from "@/lib/server/scanner"

const originalNodeEnv = process.env.NODE_ENV
const originalClamAvUrl = process.env.CLAMAV_URL

function createJpegBuffer(): Buffer {
  return Buffer.from([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46,
    0x49, 0x46, 0x00, 0x01, 0x01, 0x01, 0x00, 0x48,
    0x00, 0x48, 0x00, 0x00,
  ])
}

function createPngBuffer(): Buffer {
  return Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  ])
}

function createPdfBuffer(): Buffer {
  return Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n", "utf8")
}

function createGifBuffer(): Buffer {
  return Buffer.from("47494638396101000100800000", "hex")
}

afterEach(() => {
  process.env.NODE_ENV = originalNodeEnv
  if (originalClamAvUrl) {
    process.env.CLAMAV_URL = originalClamAvUrl
  } else {
    delete process.env.CLAMAV_URL
  }
  vi.restoreAllMocks()
})

describe("scanFile", () => {
  it("allows JPEG files without ClamAV when strict fallback validation passes", async () => {
    process.env.NODE_ENV = "production"
    delete process.env.CLAMAV_URL

    const result = await scanFile(createJpegBuffer(), "photo.jpg")

    expect(result).toEqual({ safe: true })
  })

  it("allows PNG and PDF files in strict fallback mode", async () => {
    process.env.NODE_ENV = "production"
    delete process.env.CLAMAV_URL

    const pngResult = await scanFile(createPngBuffer(), "image.png")
    const pdfResult = await scanFile(createPdfBuffer(), "document.pdf")

    expect(pngResult).toEqual({ safe: true })
    expect(pdfResult).toEqual({ safe: true })
  })

  it("rejects unsupported binary formats even when they look valid", async () => {
    delete process.env.CLAMAV_URL

    const result = await scanFile(createGifBuffer(), "animation.gif")

    expect(result.safe).toBe(false)
    expect(result.error).toBeTruthy()
  })
})
