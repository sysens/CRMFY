/**
 * Randevu Service
 * 
 * Turkiya e-ikamet randevu tekshirish xizmati
 * Clean Architecture tamoyillariga rioya qilgan holda
 */

import { createHash } from 'crypto';
import { injectable, inject } from 'tsyringe';
import * as Sentry from '@sentry/nextjs';
import { logger } from '@/lib/server/logger';
import { normalizePhoneNumber } from '@/lib/shared/phone';
import { SessionService } from './session.service';
import { CaptchaService, isCaptchaSolverEnabled } from './captcha.service';
import { RandevuCacheService } from './cache.service';
import { RANDEVU_CONFIG, RANDEVU_MESSAGES } from './constants';

export interface RandevuCheckData {
  basvuruNo: string; // Registration Number
  pasaportBelgeNo: string; // Document Number
  cepTelefonu?: string; // Phone (optional)
  eposta?: string; // Email (optional)
  yabanciKimlikNo?: string; // Foreign ID (optional)
}

export interface RandevuStatus {
  success: boolean;
  status?: string; // Holat
  permitType?: string; // İkamet İzni Türü
  dates?: string; // Muddat
  pttBarcode?: string; // PTT Barkod
  error?: string;
  attempts?: number;
}

/**
 * e-ikamet formasi kutadigan ko'rinish: (555) 123-45-67. Turkiya raqami bo'lmasa null.
 */
export function formatRandevuPhone(phone: string): string | null {
  const match = normalizePhoneNumber(phone, { defaultCountry: 'TR' })?.match(/^\+90(\d{3})(\d{3})(\d{2})(\d{2})$/);
  return match ? `(${match[1]}) ${match[2]}-${match[3]}-${match[4]}` : null;
}

/**
 * Natija keshi kaliti: ariza raqami + pasport/hujjat raqami + kontakt (telefon/email) hash'i.
 * Faqat ariza raqami bo'yicha keshlash boshqa foydalanuvchiga pasport raqamini bilmasdan
 * natijani olish imkonini berardi. Hash ishlatiladi — Redis kalitlarida PII saqlanmaydi.
 */
function buildResultCacheIdentity(data: RandevuCheckData): string {
  return createHash('sha256')
    .update(
      [
        data.basvuruNo.trim(),
        data.pasaportBelgeNo.trim().toUpperCase(),
        (data.cepTelefonu ?? '').trim(),
        (data.eposta ?? '').trim().toLowerCase(),
        (data.yabanciKimlikNo ?? '').trim(),
      ].join('|')
    )
    .digest('hex');
}

@injectable()
export class RandevuService {
  constructor(
    @inject(SessionService) private sessionService: SessionService,
    @inject(CaptchaService) private captchaService: CaptchaService,
    @inject(RandevuCacheService) private cacheService: RandevuCacheService
  ) {}

  /**
   * Randevu holatini tekshirish (caching bilan)
   */
  async checkStatus(data: RandevuCheckData): Promise<RandevuStatus> {
    let attempt = 0;
    const maxAttempts = RANDEVU_CONFIG.MAX_ATTEMPTS;

    // Captcha uchinchi tomon LLM (OpenRouter) orqali yechiladi — faqat aniq yoqilganda.
    // LLM'ga faqat captcha rasmi yuboriladi, pasport/ariza ma'lumotlari hech qachon yuborilmaydi.
    if (!isCaptchaSolverEnabled()) {
      logger.warn('Randevu check skipped: RANDEVU_CAPTCHA_SOLVER_ENABLED is not true');
      return {
        success: false,
        error: RANDEVU_MESSAGES.CAPTCHA_SOLVER_DISABLED,
        attempts: 0
      };
    }

    // Sayt javob bermay osilib qolsa ham foydalanuvchi shu vaqt ichida javob oladi
    const signal = AbortSignal.timeout(RANDEVU_CONFIG.CHECK_TIMEOUT_MS);

    try {
      // 1. Cache'dan tekshirish
      const checkType = data.cepTelefonu ? 'phone' : 'email';
      const cacheIdentity = buildResultCacheIdentity(data);
      const cachedResult = await this.cacheService.getResult(cacheIdentity, checkType);

      if (cachedResult) {
        logger.info({ checkType }, 'Returning cached result');
        return cachedResult;
      }

      Sentry.addBreadcrumb({
        category: 'randevu',
        message: 'Starting randevu check',
        level: 'info',
        data: {
          hasPhone: !!data.cepTelefonu,
          hasEmail: !!data.eposta
        }
      });

      while (attempt < maxAttempts) {
        attempt++;
        logger.info({ attempt, maxAttempts }, 'Randevu check attempt');

        try {
          // 2. Har urinishga yangi session: captcha bir martalik, umumiy session esa
          // parallel tekshiruvda boshqa ariza egasining natijasini qaytarishi mumkin
          const session = await this.sessionService.createSession(signal);

          // 3. Captcha yechish
          const captchaText = await this.captchaService.solveCaptcha(session, signal);
          
          if (!captchaText) {
            logger.warn('Captcha solving failed');
            return {
              success: false,
              error: RANDEVU_MESSAGES.API_LIMIT_REACHED,
              attempts: attempt
            };
          }

          // 4. Login qilish
          const loginResult = await this.sessionService.login(session, captchaText, data, signal);

          // Captcha xato bo'lsa, qayta urinish
          if (loginResult.errors?.captchaInputText) {
            logger.info({ attempt }, 'Captcha incorrect, retrying');
            continue;
          }

          // Login muvaffaqiyatli
          const devamEdebilir = loginResult.donusDegerleri?.devamEdebilir || 
                               loginResult.result?.donusDegerleri?.devamEdebilir;

          if (devamEdebilir) {
            // 5. Status olish
            const status = await this.sessionService.getStatus(session, signal);
            
            const result: RandevuStatus = {
              success: true,
              ...status,
              attempts: attempt
            };
            
            // 6. Natijani cache'ga saqlash (holati o'qilmagan bo'sh javob bir soatga qotib qolmasin)
            if (result.status) {
              await this.cacheService.cacheResult(cacheIdentity, checkType, result);
            }
            
            Sentry.addBreadcrumb({
              category: 'randevu',
              message: 'Randevu check successful',
              level: 'info',
              data: { attempts: attempt, hasStatus: Boolean(status.status) }
            });
            
            return result;
          } else {
            logger.warn({
              hasErrors: Boolean(loginResult.errors),
              errorFields: loginResult.errors ? Object.keys(loginResult.errors) : [],
            }, 'Login failed - invalid credentials');
            
            return {
              success: false,
              error: RANDEVU_MESSAGES.INVALID_CREDENTIALS,
              attempts: attempt
            };
          }
        } catch (error) {
          logger.error({ err: error, attempt }, 'Attempt failed');
          
          if (signal.aborted || attempt >= maxAttempts) {
            throw error;
          }
          
          // Keyingi urinishdan oldin biroz kutish
          await new Promise(resolve => setTimeout(resolve, RANDEVU_CONFIG.RETRY_DELAY_MS));
        }
      }
      
      return {
        success: false,
        error: RANDEVU_MESSAGES.MAX_ATTEMPTS_REACHED(maxAttempts),
        attempts: maxAttempts
      };
    } catch (error) {
      Sentry.captureException(error, {
        tags: { service: 'randevu' }
      });
      
      logger.error({ err: error }, 'Randevu check failed');
      
      return {
        success: false,
        error: RANDEVU_MESSAGES.SITE_UNAVAILABLE,
        attempts: attempt
      };
    }
  }
}
