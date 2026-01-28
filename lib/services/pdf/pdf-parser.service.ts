import { injectable } from 'tsyringe';
import * as Sentry from '@sentry/nextjs';

export interface TurkeyApplicationData {
  registrationNumber?: string; // 2026-11-0040386
  documentNumber?: string; // FA9081227
  phone?: string; // 5010088801
  email?: string; // informer@gmail.com
}

/**
 * PDF text extractor using pdf2json
 */
function extractTextFromPDF(buffer: Buffer): Promise<string> {
  return new Promise((resolve, reject) => {
    // Dynamic import to avoid build issues
    const PDFParser = require('pdf2json');
    const pdfParser = new PDFParser();

    pdfParser.on('pdfParser_dataError', (errData: any) => {
      reject(new Error(errData.parserError));
    });

    pdfParser.on('pdfParser_dataReady', (pdfData: any) => {
      try {
        // Extract text from all pages
        const textParts: string[] = [];
        
        if (pdfData.Pages) {
          for (const page of pdfData.Pages) {
            if (page.Texts) {
              for (const text of page.Texts) {
                if (text.R) {
                  for (const run of text.R) {
                    if (run.T) {
                      // Decode URI component (pdf2json encodes text)
                      const decoded = decodeURIComponent(run.T);
                      textParts.push(decoded);
                    }
                  }
                }
              }
            }
          }
        }
        
        resolve(textParts.join(' '));
      } catch (error) {
        reject(error);
      }
    });

    // Parse buffer
    pdfParser.parseBuffer(buffer);
  });
}

@injectable()
export class PDFParserService {
  /**
   * PDF'dan Turkiya ikamet arizasi ma'lumotlarini extract qilish
   */
  async extractTurkeyApplicationData(pdfBuffer: Buffer): Promise<TurkeyApplicationData> {
    try {
      // Extract text from PDF using pdf2json
      const text = await extractTextFromPDF(pdfBuffer);

      // Ma'lumotlarni extract qilish
      const result: TurkeyApplicationData = {};

      // 1. Registration Number (2026-11-0040386)
      const regNumberMatch = text.match(/Registration\s+Number[:\s]*(\d{4}-\d{2}-\d{7})/i);
      if (regNumberMatch) {
        result.registrationNumber = regNumberMatch[1];
      }

      // 2. Number of Document (FA9081227)
      const docNumberMatch = text.match(/Number\s+of\s+Document[:\s]*([A-Z0-9]+)/i);
      if (docNumberMatch) {
        result.documentNumber = docNumberMatch[1];
      }

      // 3. Phone 1 (5010088801)
      // "Information on Main Address/Contact in Turkey" qismidan keyin
      const phoneMatch = text.match(/Phone\s+1[:\s]*(\d{10})/i) ||
                        text.match(/Phone[:\s]*(\d{10})/i);
      if (phoneMatch) {
        result.phone = phoneMatch[1];
      }

      // 4. E-mail
      const emailMatch = text.match(/E-mail[:\s]*([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/i);
      if (emailMatch) {
        result.email = emailMatch[1];
      }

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
      Sentry.captureException(error, {
        tags: { service: 'pdf-parser' }
      });
      throw error;
    }
  }

  /**
   * Extracted data validation
   */
  validateTurkeyApplicationData(data: TurkeyApplicationData): {
    isValid: boolean;
    errors: string[];
  } {
    const errors: string[] = [];

    if (!data.registrationNumber) {
      errors.push('Registration Number topilmadi');
    }

    if (!data.documentNumber) {
      errors.push('Document Number topilmadi');
    }

    if (!data.phone && !data.email) {
      errors.push('Phone yoki Email kamida bittasi topilishi kerak');
    }

    return {
      isValid: errors.length === 0,
      errors
    };
  }
}
