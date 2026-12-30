/**
 * Randevu Check API (JSON)
 * 
 * JSON body orqali randevu holatini tekshirish
 */

import 'reflect-metadata';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withAuth } from '@/lib/server/api-handler';
import { container } from '@/lib/server/di/container';
import { RandevuService, formatRandevuPhone, type RandevuCheckData } from '@/lib/services/randevu/randevu.service';
import { RandevuRepository } from '@/lib/server/repositories/randevu.repository';
import { hasAnyResourceActionForAuth } from '@/lib/server/permissions';
import { rateLimit, getIP } from '@/lib/server/rate-limit';
import { forbidden } from '@/lib/server/responses';
import { logger } from '@/lib/server/logger';
import { RANDEVU_CONFIG, RANDEVU_MESSAGES, RANDEVU_PERMISSIONS } from '@/lib/services/randevu/constants';

const checkSchema = z.object({
  registrationNumber: z.string().min(1),
  documentNumber: z.string().min(1),
  phone: z.string().optional(),
  email: z.string().email().optional(),
  checkType: z.enum(['phone', 'email']),
});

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

  try {
    const body = await req.json();
    const parsed = checkSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json({
        error: 'Noto\'g\'ri ma\'lumotlar',
        details: parsed.error.issues.map(i => i.message),
      }, { status: 400 });
    }

    const { registrationNumber, documentNumber, phone, email, checkType } = parsed.data;

    if (checkType === 'phone' && !phone) {
      return NextResponse.json({
        error: 'Telefon raqami kiritilmagan'
      }, { status: 400 });
    }

    if (checkType === 'email' && !email) {
      return NextResponse.json({
        error: 'Email kiritilmagan'
      }, { status: 400 });
    }

    const checkData: RandevuCheckData = {
      basvuruNo: registrationNumber,
      pasaportBelgeNo: documentNumber,
    };

    if (checkType === 'phone' && phone) {
      const formatted = formatRandevuPhone(phone);
      if (!formatted) {
        return NextResponse.json({ error: RANDEVU_MESSAGES.INVALID_PHONE }, { status: 400 });
      }
      checkData.cepTelefonu = formatted;
    } else if (email) {
      checkData.eposta = email;
    }

    // Pasport/hujjat raqamlari, telefon va email loglarga yozilmaydi (PII).
    logger.info({
      checkType,
      userId: auth.user.id,
      workspaceId: auth.workspace?.id,
      registrationNumberLength: checkData.basvuruNo.length,
      documentNumberLength: checkData.pasaportBelgeNo.length,
    }, 'Randevu check started');

    const randevuService = container.resolve(RandevuService);
    const result = await randevuService.checkStatus(checkData);

    logger.info({
      success: result.success,
      attempts: result.attempts,
      hasStatus: Boolean(result.status),
      userId: auth.user.id,
    }, 'Randevu check completed');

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
        logger.error({ err: dbError }, 'Failed to save randevu check to database');
      }
    }

    return NextResponse.json({
      success: result.success,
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
