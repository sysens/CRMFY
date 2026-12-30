import net from "node:net"
import { fileTypeFromBuffer } from "file-type"
import {
  isAllowedDetectedUploadFileType,
  MAX_UPLOAD_FILE_SIZE_BYTES,
} from "@/lib/shared/upload-policy"
import { logger } from "./logger"

interface ScannerResult {
  safe?: boolean
  infected?: boolean
  error?: string
}

let hasLoggedStrictFallbackWarning = false
const DEFAULT_CLAMAV_SCAN_TIMEOUT_MS = 60_000

function getClamAvScanTimeoutMs(): number {
  const raw = Number(process.env.CLAMAV_SCAN_TIMEOUT_MS ?? "")
  return Number.isFinite(raw) && raw >= 5_000 ? Math.trunc(raw) : DEFAULT_CLAMAV_SCAN_TIMEOUT_MS
}

async function scanWithClamd(buffer: Buffer, host: string, port: number): Promise<{ safe: boolean; error?: string }> {
  return new Promise((resolve, reject) => {
    const socket = new net.Socket()
    const responseChunks: Buffer[] = []
    let settled = false

    const finish = (result: { safe: boolean; error?: string } | Error) => {
      if (settled) return
      settled = true
      socket.destroy()
      if (result instanceof Error) {
        reject(result)
      } else {
        resolve(result)
      }
    }

    // Virus nomida ham "OK" uchraydi, shuning uchun faqat javob oxiridagi hukm o'qiladi
    const finishWithVerdict = () => {
      const response = Buffer.concat(responseChunks).toString("utf8").replace(/\0/g, "").trim()
      if (/\bFOUND$/.test(response)) {
        finish({ safe: false, error: "Faylda virus aniqlandi!" })
      } else if (/: OK$/.test(response)) {
        finish({ safe: true })
      } else {
        finish(new Error(`ClamAV returned no verdict: ${response || "connection closed"}`))
      }
    }

    socket.setTimeout(getClamAvScanTimeoutMs(), () => finish(new Error("ClamAV scan timeout")))

    socket.on("data", (chunk) => {
      const bufferChunk = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      responseChunks.push(bufferChunk)
      // "z" bilan yuborilgan buyruqqa clamd javobi NUL bilan tugaydi
      if (bufferChunk.includes(0)) finishWithVerdict()
    })

    socket.on("end", finishWithVerdict)
    socket.on("close", finishWithVerdict)
    socket.on("error", finish)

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
  if (buffer.length > MAX_UPLOAD_FILE_SIZE_BYTES) {
    return { safe: false, error: "Fayl hajmi juda katta (maksimum 10MB)" }
  }

  if (buffer.length < 16) {
    return { safe: false, error: "Fayl formati noto'g'ri" }
  }

  const isExecutable = buffer[0] === 0x4D && buffer[1] === 0x5A
  const isElf = buffer[0] === 0x7F && buffer[1] === 0x45 && buffer[2] === 0x4C && buffer[3] === 0x46
  if (isExecutable || isElf) {
    return { safe: false, error: "Bunday turdagi fayllarni yuklash xavfsizlik nuqtai nazaridan taqiqlangan" }
  }

  const detectedFileType = await fileTypeFromBuffer(buffer)
  if (!isAllowedDetectedUploadFileType(detectedFileType)) {
    return { safe: false, error: "Faqat JPG, PNG yoki PDF fayllarni yuklash mumkin" }
  }

  const clamavUrl = process.env.CLAMAV_URL
  if (clamavUrl) {
    try {
      if (clamavUrl.startsWith("http://") || clamavUrl.startsWith("https://")) {
        const response = await fetch(`${clamavUrl}/scan`, {
          method: "POST",
          body: new Uint8Array(buffer),
          headers: { "Content-Type": "application/octet-stream" },
          signal: AbortSignal.timeout(getClamAvScanTimeoutMs()),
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

  if (!clamavUrl && process.env.NODE_ENV === "production" && !hasLoggedStrictFallbackWarning) {
    hasLoggedStrictFallbackWarning = true
    logger.warn(
      "CLAMAV_URL topilmadi. Uploadlar vaqtincha strict file-type tekshiruvi bilan qabul qilinmoqda"
    )
  }

  return { safe: true }
}
