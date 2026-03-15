import net from "node:net"
import { logger } from "./logger"

/**
 * Placeholder for virus scanning. 
 * In production, you would connect this to a ClamAV REST API or a similar service.
 */
interface ScannerResult {
  safe?: boolean
  infected?: boolean
  error?: string
}

function canBypassAntivirusInCurrentEnv(): boolean {
  return process.env.NODE_ENV !== "production" || process.env.ALLOW_UNSCANNED_UPLOADS === "1"
}

async function scanWithClamd(buffer: Buffer, host: string, port: number): Promise<{ safe: boolean; error?: string }> {
  return new Promise((resolve, reject) => {
    const socket = new net.Socket()
    const responseChunks: Buffer[] = []
    let settled = false

    const finish = (result: { safe: boolean; error?: string }, close = true) => {
      if (settled) return
      settled = true
      if (close) {
        socket.destroy()
      }
      resolve(result)
    }

    socket.setTimeout(20000, () => {
      if (settled) return
      settled = true
      socket.destroy()
      reject(new Error("ClamAV scan timeout"))
    })

    socket.on("data", (chunk) => {
      const bufferChunk = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      responseChunks.push(bufferChunk)
      const response = Buffer.concat(responseChunks).toString("utf8").trim()
      if (response.length === 0) return
      if (response.includes("OK")) {
        finish({ safe: true })
        return
      }
      if (response.includes("FOUND")) {
        finish({ safe: false, error: "Faylda virus aniqlandi!" })
        return
      }
    })

    socket.on("error", (err) => {
      if (settled) return
      settled = true
      reject(err)
    })

    socket.connect(port, host, () => {
      socket.write("zINSTREAM\0")
      const chunkSize = 1024 * 1024
      for (let offset = 0; offset < buffer.length; offset += chunkSize) {
        const len = Math.min(chunkSize, buffer.length - offset)
        const header = Buffer.alloc(4)
        header.writeUInt32BE(len, 0)
        socket.write(header)
        socket.write(buffer.subarray(offset, offset + len))
      }
      socket.write(Buffer.alloc(4))
      socket.end()
    })
  })
}

export async function scanFile(buffer: Buffer, _filename: string): Promise<{ safe: boolean; error?: string }> {
  // 1. Basic check: File size (CRM limit 20MB)
  if (buffer.length > 20 * 1024 * 1024) {
    return { safe: false, error: "Fayl hajmi juda katta (maksimum 20MB)" }
  }

  if (buffer.length < 4) {
    return { safe: false, error: "Fayl formati noto'g'ri" }
  }

  // 2. Magic byte check for potentially dangerous files (basic implementation)
  const isExecutable = buffer[0] === 0x4D && buffer[1] === 0x5A // MZ (Windows EXE)
  const isElf = buffer[0] === 0x7F && buffer[1] === 0x45 && buffer[2] === 0x4C && buffer[3] === 0x46 // ELF (Linux)
  
  if (isExecutable || isElf) {
    return { safe: false, error: "Bunday turdagi fayllarni yuklash xavfsizlik nuqtai nazaridan taqiqlangan" }
  }

  // 2.1 Basic MIME sniffing via magic bytes
  const header = buffer.subarray(0, 16)
  const isPdf = header.length >= 4 && header[0] === 0x25 && header[1] === 0x50 && header[2] === 0x44 && header[3] === 0x46 // %PDF
  const isPng = header.length >= 8 && header[0] === 0x89 && header[1] === 0x50 && header[2] === 0x4E && header[3] === 0x47
  const isJpeg = header.length >= 3 && header[0] === 0xFF && header[1] === 0xD8 && header[2] === 0xFF
  const isGif = header.length >= 6 && header[0] === 0x47 && header[1] === 0x49 && header[2] === 0x46 && header[3] === 0x38
  const isWebp = header.length >= 12 && header[0] === 0x52 && header[1] === 0x49 && header[2] === 0x46 && header[3] === 0x46 && header[8] === 0x57 && header[9] === 0x45 && header[10] === 0x42 && header[11] === 0x50
  const isMp4 = header.length >= 12 && header[4] === 0x66 && header[5] === 0x74 && header[6] === 0x79 && header[7] === 0x70
  const isMp3 = header.length >= 3 && header[0] === 0x49 && header[1] === 0x44 && header[2] === 0x33
  const isWav = header.length >= 12 && header[0] === 0x52 && header[1] === 0x49 && header[2] === 0x46 && header[3] === 0x46 && header[8] === 0x57 && header[9] === 0x41 && header[10] === 0x56 && header[11] === 0x45
  const isOgg = header.length >= 4 && header[0] === 0x4F && header[1] === 0x67 && header[2] === 0x67 && header[3] === 0x53

  if (!(isPdf || isPng || isJpeg || isGif || isWebp || isMp4 || isMp3 || isWav || isOgg)) {
    return { safe: false, error: "Fayl formati noto'g'ri yoki qo'llab-quvvatlanmaydi" }
  }

  // 3. Integration point for ClamAV (if configured)
  const clamavUrl = process.env.CLAMAV_URL
  if (clamavUrl) {
    try {
      if (clamavUrl.startsWith("http://") || clamavUrl.startsWith("https://")) {
        const response = await fetch(`${clamavUrl}/scan`, {
          method: "POST",
          body: new Uint8Array(buffer),
          headers: { "Content-Type": "application/octet-stream" },
        })

        if (!response.ok) {
          logger.error(
            { status: response.status, statusText: response.statusText },
            "ClamAV scan HTTP error"
          )
          return { safe: false, error: "Xavfsizlik tekshiruvida xatolik yuz berdi" }
        }

        const result = (await response.json()) as ScannerResult
        if (result.safe !== true || result.infected === true) {
          return { safe: false, error: result.error || "Faylda virus aniqlandi!" }
        }
      } else {
        const target = clamavUrl.includes("://") ? new URL(clamavUrl) : new URL(`tcp://${clamavUrl}`)
        const host = target.hostname
        const port = Number(target.port || "3310")
        const result = await scanWithClamd(buffer, host, port)
        if (!result.safe) {
          return { safe: false, error: result.error || "Faylda virus aniqlandi!" }
        }
      }
    } catch (error) {
      logger.error({ err: error }, "ClamAV scan failed")
      return { safe: false, error: "Xavfsizlik tekshiruvida xatolik yuz berdi" }
    }
  }

  if (!canBypassAntivirusInCurrentEnv()) {
    return {
      safe: false,
      error: "Faylni yuklash uchun antivirus tekshiruvi majburiy. Iltimos, tizim administratoriga murojaat qiling.",
    }
  }

  return { safe: true }
}
