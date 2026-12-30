/**
 * Randevu PDF Check API
 * 
 * PDF'dan ma'lumot extract qilib, randevu holatini tekshirish
 */

import 'reflect-metadata';
import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/server/api-handler';
import { container } from '@/lib/server/di/container';
import { PDFParserService } from '@/lib/services/pdf/pdf-parser.service';
import { RandevuService, formatRandevuPhone, type RandevuCheckData } from '@/lib/services/randevu/randevu.service';
import { RandevuRepository } from '@/lib/server/repositories/randevu.repository';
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
    key: `randevu-check:${auth.user.id}:${ip}`,
    limit: RANDEVU_CONFIG.RATE_LIMIT_MAX,
    windowSeconds: RANDEVU_CONFIG.RATE_LIMIT_WINDOW_SECONDS,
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
    const checkType = formData.get('checkType') as 'email' | 'phone' | null;

    if (!file) {
      return NextResponse.json({ error: 'Fayl yuklanmadi' }, { status: 400 });
    }

    if (file.type !== 'application/pdf') {
      return NextResponse.json({ error: 'Faqat PDF fayl qabul qilinadi' }, { status: 400 });
    }

    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json({ error: 'Fayl hajmi juda katta (max 10MB)' }, { status: 400 });
    }

    if (!checkType || !['email', 'phone'].includes(checkType)) {
      return NextResponse.json({ error: 'checkType (email yoki phone) ko\'rsatilishi kerak' }, { status: 400 });
    }

    // Fayl xavfsizligini tekshirish
    const buffer = await readUploadedFileToBuffer(file, {
      maxBytes: MAX_FILE_SIZE,
    });

    const scan = await scanFile(buffer, file.name);
    if (!scan.safe) {
      return NextResponse.json({ error: scan.error || 'Faylda xavf aniqlandi' }, { status: 400 });
    }

    // PDF'dan ma'lumot extract qilish
    const pdfParser = container.resolve(PDFParserService);
    const extractedData = await pdfParser.extractTurkeyApplicationData(buffer).catch((error: unknown) => {
      logger.warn({ err: error }, 'Randevu PDF could not be read');
      return null;
    });
    if (!extractedData) {
      return NextResponse.json({ error: RANDEVU_MESSAGES.UNREADABLE_PDF }, { status: 400 });
    }

    // Validation
    const validation = pdfParser.validateTurkeyApplicationData(extractedData);
    if (!validation.isValid) {
      return NextResponse.json({
        error: 'PDF\'dan kerakli ma\'lumotlar topilmadi',
        details: validation.errors
      }, { status: 400 });
    }

    // Check type'ga qarab phone yoki email borligini tekshirish
    if (checkType === 'phone' && !extractedData.phone) {
      return NextResponse.json({
        error: 'PDF\'da telefon raqami topilmadi. Email orqali tekshirishni tanlang yoki PDF\'ni tekshiring.'
      }, { status: 400 });
    }

    if (checkType === 'email' && !extractedData.email) {
      return NextResponse.json({
        error: 'PDF\'da email topilmadi. Telefon orqali tekshirishni tanlang yoki PDF\'ni tekshiring.'
      }, { status: 400 });
    }

    // Randevu check data tayyorlash
    const checkData: RandevuCheckData = {
      basvuruNo: extractedData.registrationNumber!,
      pasaportBelgeNo: extractedData.documentNumber!,
    };

    if (checkType === 'phone') {
      // Telefon raqamini formatlash: 5000000001 -> (500) 000-00-01
      const formatted = formatRandevuPhone(extractedData.phone!);
      if (!formatted) {
        return NextResponse.json({ error: RANDEVU_MESSAGES.INVALID_PHONE }, { status: 400 });
      }
      checkData.cepTelefonu = formatted;
    } else {
      checkData.eposta = extractedData.email!;
    }

    // Pasport/hujjat raqamlari, telefon va email loglarga yozilmaydi (PII).
    logger.info({
      checkType,
      userId: auth.user.id,
      workspaceId: auth.workspace?.id,
      registrationNumberLength: checkData.basvuruNo.length,
      documentNumberLength: checkData.pasaportBelgeNo.length,
    }, 'Randevu check started');

    // Randevu holatini tekshirish (caching bilan)
    const randevuService = container.resolve(RandevuService);
    const result = await randevuService.checkStatus(checkData);

    logger.info({
      success: result.success,
      attempts: result.attempts,
      hasStatus: Boolean(result.status),
      userId: auth.user.id,
    }, 'Randevu check completed');

    // Database'ga saqlash
    if (auth.workspace) {
      try {
        const randevuRepo = container.resolve(RandevuRepository);
        await randevuRepo.create({
          workspaceId: auth.workspace.id,
          userId: auth.user.id,
          basvuruNo: checkData.basvuruNo,
          pasaportBelgeNo: checkData.pasaportBelgeNo,
          checkType,
          success: result.success,
          status: result.status,
          permitType: result.permitType,
          dates: result.dates,
          pttBarcode: result.pttBarcode,
          error: result.error,
          attempts: result.attempts || 1,
        });
      } catch (dbError) {
        // Database xatosi check'ni to'xtatmasin
        logger.error({ err: dbError }, 'Failed to save randevu check to database');
      }
    }

    return NextResponse.json({
      success: result.success,
      extractedData: {
        registrationNumber: extractedData.registrationNumber,
        documentNumber: extractedData.documentNumber,
        phone: extractedData.phone,
        email: extractedData.email,
      },
      checkType,
      randevuStatus: result.success ? {
        status: result.status,
        permitType: result.permitType,
        dates: result.dates,
        pttBarcode: result.pttBarcode,
      } : undefined,
      error: result.error,
      attempts: result.attempts,
    });
  } catch (error: unknown) {
    logger.error({ err: error }, 'Randevu check error');
    return NextResponse.json({ error: RANDEVU_MESSAGES.CHECK_FAILED }, { status: 500 });
  }
}, { requiredModule: "tr_residence" });
