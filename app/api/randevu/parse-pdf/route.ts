/**
 * Randevu PDF Parse API
 * 
 * PDF'dan ma'lumot extract qilish (tekshirishsiz)
 */

import 'reflect-metadata';
import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/server/api-handler';
import { container } from '@/lib/server/di/container';
import { PDFParserService } from '@/lib/services/pdf/pdf-parser.service';
import { hasAnyResourceActionForAuth } from '@/lib/server/permissions';
import { rateLimit, getIP } from '@/lib/server/rate-limit';
import { forbidden } from '@/lib/server/responses';
import { scanFile } from '@/lib/server/scanner';
import { logger } from '@/lib/server/logger';
import { readUploadedFileToBuffer } from '@/lib/server/upload/read-uploaded-file';
import { RANDEVU_CONFIG, RANDEVU_MESSAGES, RANDEVU_PERMISSIONS } from '@/lib/services/randevu/constants';

const MAX_FILE_SIZE = RANDEVU_CONFIG.MAX_FILE_SIZE;

export const runtime = 'nodejs';

export const POST = withAuth(async (req, auth) => {
  if (!(await hasAnyResourceActionForAuth(auth, RANDEVU_PERMISSIONS))) {
    return forbidden('Missing permission: applications:view');
  }

  const ip = getIP(req);
  const limiter = await rateLimit({
    key: `randevu-parse:${auth.user.id}:${ip}`,
    limit: 30,
    windowSeconds: 60,
  });

  if (!limiter.isAllowed) {
    return NextResponse.json(
      { error: `Juda ko'p urinish. ${limiter.reset} soniyadan keyin qayta urinib ko'ring.` },
      { status: 429 }
    );
  }

  // Bundan katta so'rovni Next qirqib qo'yadi va forma o'qilmaydi; 1 MB — fayl atrofidagi forma uchun
  if (Number(req.headers.get('content-length')) > MAX_FILE_SIZE + 1024 * 1024) {
    return NextResponse.json({ error: RANDEVU_MESSAGES.FILE_TOO_LARGE }, { status: 400 });
  }

  try {
    const formData = await req.formData();
    const file = formData.get('file') as File | null;

    if (!file) {
      return NextResponse.json({ error: 'Fayl yuklanmadi' }, { status: 400 });
    }

    if (file.type !== 'application/pdf') {
      return NextResponse.json({ error: 'Faqat PDF fayl qabul qilinadi' }, { status: 400 });
    }

    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json({ error: 'Fayl hajmi juda katta (max 10MB)' }, { status: 400 });
    }

    const buffer = await readUploadedFileToBuffer(file, {
      maxBytes: MAX_FILE_SIZE,
    });

    const scan = await scanFile(buffer, file.name);
    if (!scan.safe) {
      return NextResponse.json({ error: scan.error || 'Faylda xavf aniqlandi' }, { status: 400 });
    }

    const pdfParser = container.resolve(PDFParserService);
    const extractedData = await pdfParser.extractTurkeyApplicationData(buffer).catch((error: unknown) => {
      logger.warn({ err: error }, 'Randevu PDF could not be read');
      return null;
    });
    if (!extractedData) {
      return NextResponse.json({ error: RANDEVU_MESSAGES.UNREADABLE_PDF }, { status: 400 });
    }

    const validation = pdfParser.validateTurkeyApplicationData(extractedData);

    logger.info({
      userId: auth.user.id,
      isValid: validation.isValid,
      errorCount: validation.errors.length,
      hasRegistrationNumber: Boolean(extractedData.registrationNumber),
      hasDocumentNumber: Boolean(extractedData.documentNumber),
      hasPhone: Boolean(extractedData.phone),
      hasEmail: Boolean(extractedData.email),
    }, 'PDF parsed');

    return NextResponse.json({
      success: validation.isValid,
      data: {
        registrationNumber: extractedData.registrationNumber,
        documentNumber: extractedData.documentNumber,
        phone: extractedData.phone,
        email: extractedData.email,
      },
      errors: validation.errors.length > 0 ? validation.errors : undefined,
    });
  } catch (error: unknown) {
    logger.error({ err: error }, 'PDF parse error');
    return NextResponse.json({ error: RANDEVU_MESSAGES.FILE_READ_FAILED }, { status: 500 });
  }
}, { requiredModule: "tr_residence" });
