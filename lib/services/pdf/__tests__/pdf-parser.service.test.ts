import 'reflect-metadata'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@sentry/nextjs', () => ({ addBreadcrumb: vi.fn(), captureException: vi.fn() }))
vi.mock('@/lib/server/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

import { PDFParserService } from '../pdf-parser.service'

/** Satr bo'laklari: matn oldingisi tugagan joydan yoziladi, son esa yozuvni shu x nuqtaga ko'chiradi */
type Line = string | Array<string | number>

/** Bitta sahifali haqiqiy PDF: har bir satr alohida matn bo'lagi */
function buildPdf(lines: Line[], scale = 1): Buffer {
  const text = lines
    .flatMap((line, index) =>
      [50, ...(typeof line === 'string' ? [line] : line)].map((piece) =>
        typeof piece === 'number'
          ? `1 0 0 1 ${piece} ${750 - index * 20} Tm`
          : `(${piece.replace(/[()\\]/g, '\\$&')}) Tj`
      )
    )
    .join('\n')
  const stream = `${scale} 0 0 ${scale} 0 0 cm\nBT /F1 12 Tf\n${text}\nET`
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]

  let pdf = '%PDF-1.4\n'
  const offsets = objects.map((body, index) => {
    const offset = pdf.length
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`
    return offset
  })
  const xref = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  pdf += offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
  return Buffer.from(pdf, 'latin1')
}

const BASE = ['Registration Number: 2026-11-0000001', 'Number of Document: AB1234567']

function extract(...lines: string[]) {
  return new PDFParserService().extractTurkeyApplicationData(buildPdf([...BASE, ...lines]))
}

describe('PDFParserService', () => {
  it('reads a PDF whose text contains a percent sign', async () => {
    expect(await extract('Fee 100% paid', 'Phone 1: 5000000001', 'E-mail: Person@Example.com')).toEqual({
      registrationNumber: '2026-11-0000001',
      documentNumber: 'AB1234567',
      phone: '5000000001',
      email: 'person@example.com',
    })
  })

  it.each([
    ['a formatted labelled phone', ['Foreigner ID: 99123456789', 'Phone 1: +90 (500) 123-45-67'], '5001234567'],
    ['a formatted phone without a label', ['Foreigner ID: 99123456789', '+90 (500) 123-45-67'], '5001234567'],
    ['a trunk prefix', ['Telefon: 0500 123 45 67'], '5001234567'],
    ['a labelled foreign phone in full', ['Phone 1: +998901234567'], '998901234567'],
    ['no phone when only the foreigner ID is there', ['Foreigner ID: 99512345678'], undefined],
  ])('extracts %s', async (_name, lines, phone) => {
    expect((await extract(...lines)).phone).toBe(phone)
  })

  // Brauzerdan chop etilgan PDF 0.75 masshtabda keladi
  it.each([1, 0.75])('joins the split pieces of a line at page scale %s but keeps columns apart', async (scale) => {
    const pdf = buildPdf(
      [
        ['Registration Number: 2026-1', '1-0000777', 300, '5550001'],
        ['Number of Document: A', 'B7654321'],
        ['Phone 1: 5051', '1', '12233', 300, '44'],
        ['E-mail: ', 'T', 'alaba.Edu@Example.com', 300, 'Ankara'],
      ],
      scale
    )

    expect(await new PDFParserService().extractTurkeyApplicationData(pdf)).toEqual({
      registrationNumber: '2026-11-0000777',
      documentNumber: 'AB7654321',
      phone: '5051112233',
      email: 'talaba.edu@example.com',
    })
  })
})
