import { injectable } from 'tsyringe';
import * as Sentry from '@sentry/nextjs';
import { logger } from '@/lib/server/logger';

export interface TurkeyApplicationData {
  registrationNumber?: string; // 2026-11-0000001
  documentNumber?: string; // AB1234567
  phone?: string; // 5000000001
  email?: string; // informer@gmail.com
}

/** pdf2json matn bo'lagi: x, y sahifa birligida (1 birlik = 16 pt), w esa pt'da va sahifa masshtabisiz */
interface PdfText {
  x: number;
  y: number;
  w: number;
  R?: Array<{ T?: string }>;
}

/** Kerning tufayli yonma-yon bo'laklar shuncha birlikkacha ustma-ust tushadi; so'zlar orasi bundan keng */
const PIECE_TOLERANCE = 0.1;

/**
 * PDF bitta raqam yoki so'zni bo'laklab yozishi mumkin ("5051" + "1" + "12233"): oldingisi tugagan joydan
 * boshlangan bo'lak bo'shliqsiz ulanadi, qolganlari orasiga bo'shliq qo'yiladi.
 * shortcut: sahifa masshtabi bo'laklar ustma-ust tushmasligidan taxmin qilinadi, pdf2json uni bera boshlasa o'shani oling.
 */
function joinPageTexts(texts: PdfText[]): string {
  const distances = texts.map((text, index) => {
    const previous = texts[index - 1];
    if (!previous || Math.abs(text.y - previous.y) >= PIECE_TOLERANCE) return Infinity;
    const distance = text.x - previous.x;
    // Deyarli o'sha joyga qayta yozilgan matn (qalin harf effekti) davomi emas
    return distance > PIECE_TOLERANCE / 2 ? distance : Infinity;
  });
  const scale = distances.reduce(
    (min, distance, index) => (distance === Infinity ? min : Math.min(min, (distance + PIECE_TOLERANCE) / texts[index - 1].w)),
    1 / 16
  );

  return texts
    .map((text, index) => {
      // pdf2json 4 oddiy matn qaytaradi: decodeURIComponent "100%" da xato berardi
      const value = (text.R ?? []).map((run) => run.T ?? '').join('');
      const continues = distances[index] - (texts[index - 1]?.w ?? 0) * scale <= PIECE_TOLERANCE;
      return continues ? value : ` ${value}`;
    })
    .join('');
}

/**
 * PDF text extractor using pdf2json
 */
function extractTextFromPDF(buffer: Buffer): Promise<string> {
  return new Promise((resolve, reject) => {
    const PDFParser = require('pdf2json');
    const pdfParser = new PDFParser();

    pdfParser.on('pdfParser_dataError', (errData: any) => {
      reject(new Error(errData.parserError));
    });

    pdfParser.on('pdfParser_dataReady', (pdfData: any) => {
      try {
        const pages: Array<{ Texts?: PdfText[] }> = pdfData.Pages ?? [];
        resolve(pages.map((page) => joinPageTexts(page.Texts ?? [])).join(' '));
      } catch (error) {
        reject(error);
      }
    });

    // pdf2json umumiy xotira havzasidagi kichik Buffer'ni 0-ofsetdan (begona ma'lumotdan) o'qiydi — alohida nusxa beriladi
    pdfParser.parseBuffer(Buffer.from(new Uint8Array(buffer).buffer));
  });
}

const PHONE_LABEL = String.raw`(?:Phone|Telefon)(?:\s*1\b)?[:\s)]*`;
// Turk mobil raqami: +90 (5XX) XXX-XX-XX, 05XX XXX XX XX, 5XXXXXXXXX
const TR_MOBILE = String.raw`\(?(?:(?:\+|00)?90|0)?[\s()-]*(5\d{2})[\s()-]*(\d{3})[\s-]*(\d{2})[\s-]*(\d{2})(?!\d)`;

function extractPhone(text: string): string | undefined {
  const labelled = text.match(new RegExp(PHONE_LABEL + TR_MOBILE, 'i'));
  if (labelled) return labelled.slice(1).join('');

  const labelledDigits = text.match(new RegExp(String.raw`${PHONE_LABEL}\+?(\d{10,15})(?!\d)`, 'i'));
  if (labelledDigits) return labelledDigits[1].replace(/^0+/, '');

  // Yorliqsiz faqat mobil raqam olinadi: 99 bilan boshlanadigan 11 xonali raqam — chet ellik ID'si
  return text.match(new RegExp(String.raw`(?<![\w-])` + TR_MOBILE))?.slice(1).join('');
}

@injectable()
export class PDFParserService {
  async extractTurkeyApplicationData(pdfBuffer: Buffer): Promise<TurkeyApplicationData> {
    try {
      const text = await extractTextFromPDF(pdfBuffer);
      
      // Matn namunasi loglanmaydi: unda pasport/shaxsiy ma'lumotlar bo'ladi.
      logger.info({ textLength: text.length }, 'PDF text extracted');

      const result: TurkeyApplicationData = {};

      // Normalize text - replace Turkish special chars and clean whitespace
      const normalizedText = text
        .replace(/[\u0131]/g, 'i') // Turkish dotless i -> i
        .replace(/[\u0130]/g, 'I') // Turkish dotted I -> I
        .replace(/\s+/g, ' ');

      // 1. Registration Number (2026-11-0000001)
      const regNumberMatch = normalizedText.match(/Registration\s*Number[:\s)]*(\d{4}-\d{2}-\d{7})/i) ||
                             normalizedText.match(/Kayit\s*Numarasi[:\s)]*(\d{4}-\d{2}-\d{7})/i) ||
                             normalizedText.match(/(\d{4}-\d{2}-\d{7})/);
      if (regNumberMatch) {
        result.registrationNumber = regNumberMatch[1];
      }

      // 2. Number of Document / Belge No (AB1234567)
      const docNumberMatch = normalizedText.match(/Number\s+of\s+Document[:\s)]*([A-Z]{1,2}\d{6,8})/i) ||
                             normalizedText.match(/Belge\s*No[:\s)]*([A-Z]{1,2}\d{6,8})/i) ||
                             normalizedText.match(/Document[:\s)]*([A-Z]{1,2}\d{6,8})/i) ||
                             normalizedText.match(/([A-Z]{2}\d{7})/);
      if (docNumberMatch) {
        result.documentNumber = docNumberMatch[1];
      }

      // 3. Phone 1 (5000000001)
      const phone = extractPhone(normalizedText);
      if (phone) {
        result.phone = phone;
      }

      // 4. E-mail / E Posta
      const emailMatch = normalizedText.match(/E[-\s]?mail[:\s)]*([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/i) ||
                        normalizedText.match(/E[-\s]?Posta[:\s)]*([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/i) ||
                        normalizedText.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/i);
      if (emailMatch) {
        result.email = emailMatch[1].toLowerCase();
      }

      logger.info({
        hasRegistrationNumber: !!result.registrationNumber,
        hasDocumentNumber: !!result.documentNumber,
        hasPhone: !!result.phone,
        hasEmail: !!result.email,
      }, 'PDF data extracted');

      Sentry.addBreadcrumb({
        category: 'pdf.parse',
        message: 'PDF data extracted successfully',
        level: 'info',
        data: {
          hasRegistrationNumber: !!result.registrationNumber,
          hasDocumentNumber: !!result.documentNumber,
          hasPhone: !!result.phone,
          hasEmail: !!result.email
        }
      });

      return result;
    } catch (error) {
      // Shikastlangan fayl foydalanuvchining xatosi: u tushunarli javob oladi, egaga ogohlantirish kerak emas
      logger.warn({ err: error }, 'PDF parse error');
      throw error;
    }
  }

  validateTurkeyApplicationData(data: TurkeyApplicationData): {
    isValid: boolean;
    errors: string[];
  } {
    const errors: string[] = [];

    if (!data.registrationNumber) {
      errors.push("PDF'da ro'yxat raqami topilmadi");
    }

    if (!data.documentNumber) {
      errors.push('hujjat raqami topilmadi');
    }

    if (!data.phone && !data.email) {
      errors.push('telefon ham, email ham topilmadi');
    }

    return {
      isValid: errors.length === 0,
      errors
    };
  }
}
