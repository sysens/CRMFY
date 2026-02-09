import { createQueue } from "./queue"
import { logger } from "./logger"

export const PDF_PROCESSING_QUEUE = "pdf-processing"

export type PdfEntityType = "contact" | "deal" | "lead"

export type PdfProcessingJob = {
  workspaceId: string
  fileUrl: string
  fileName: string
  entityType: PdfEntityType
  entityId: string
  fieldDefinitionId?: string
}

const pdfProcessingQueue = createQueue<PdfProcessingJob>(PDF_PROCESSING_QUEUE)

type PdfParseResult = {
  text?: string
}

type PdfParseFn = (buffer: Buffer) => Promise<PdfParseResult>

export async function enqueuePdfProcessingJob(job: PdfProcessingJob): Promise<void> {
  await pdfProcessingQueue.add("process-pdf", job, {
    maxAttempts: 2,
  })
}

export async function processPdfProcessingJob(job: PdfProcessingJob): Promise<void> {
  const response = await fetch(job.fileUrl, {
    signal: AbortSignal.timeout(30_000),
  })

  if (!response.ok) {
    throw new Error(`Failed to download file: ${response.status}`)
  }

  const buffer = Buffer.from(await response.arrayBuffer())

  let extractedText = ""

  try {
    const { createRequire } = await import("module")
    const require = createRequire(import.meta.url)
    const pdfModule: unknown = require("pdf-parse")

    if (typeof pdfModule === "function") {
      const parsePdf = pdfModule as PdfParseFn
      const parsed = await parsePdf(buffer)
      extractedText = parsed.text ?? ""
    }
  } catch (error: unknown) {
    logger.error(
      {
        err: error,
        workspaceId: job.workspaceId,
        entityType: job.entityType,
        entityId: job.entityId,
      },
      "PDF extraction failed in background job",
    )
    throw error
  }

  if (extractedText && job.fieldDefinitionId) {
    logger.info(
      {
        workspaceId: job.workspaceId,
        entityType: job.entityType,
        entityId: job.entityId,
        fieldDefinitionId: job.fieldDefinitionId,
        textLength: extractedText.length,
      },
      "PDF text extracted - CustomFieldValue save skipped (model not available)",
    )
  }
}
