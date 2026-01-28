/**
 * Randevu Service
 * 
 * Turkiya e-ikamet randevu tekshirish xizmati
 * Clean Architecture tamoyillariga rioya qilgan holda
 */

import { injectable, inject } from 'tsyringe';
import * as Sentry from '@sentry/nextjs';
import { logger } from '@/lib/server/logger';
import { SessionService } from './session.service';
import { CaptchaService } from './captcha.service';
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
  async checkStatus(data: RandevuCheckData, userId?: string): Promise<RandevuStatus> {
    const spanContext = {
      name: 'randevu.checkStatus',
      op: 'randevu.check'
    };

    let attempt = 0;
    const maxAttempts = RANDEVU_CONFIG.MAX_ATTEMPTS;

    try {
      // 1. Cache'dan tekshirish
      const checkType = data.cepTelefonu ? 'phone' : 'email';
      const cachedResult = await this.cacheService.getResult(data.basvuruNo, checkType);
      
      if (cachedResult) {
        logger.info({ basvuruNo: data.basvuruNo }, 'Returning cached result');
        return cachedResult;
      }

      Sentry.addBreadcrumb({
        category: 'randevu',
        message: 'Starting randevu check',
        level: 'info',
        data: {
          basvuruNo: data.basvuruNo,
          hasPhone: !!data.cepTelefonu,
          hasEmail: !!data.eposta
        }
      });

      while (attempt < maxAttempts) {
        attempt++;
        logger.info({ attempt, maxAttempts }, 'Randevu check attempt');

        try {
          // 2. Session olish (cache'dan yoki yangi yaratish)
          let session = userId ? await this.cacheService.getSession(userId) : null;
          
          if (!session || !this.sessionService.isSessionValid(session)) {
            session = await this.sessionService.createSession();
            if (userId) {
              await this.cacheService.cacheSession(userId, session);
            }
          }

          // 3. Captcha yechish
          const captchaText = await this.captchaService.solveCaptcha(session);
          
          if (!captchaText) {
            logger.warn('Captcha solving failed - API limit reached');
            return {
              success: false,
              error: RANDEVU_MESSAGES.API_LIMIT_REACHED,
              attempts: attempt
            };
          }

          // 4. Login qilish
          const loginResult = await this.sessionService.login(session, captchaText, data);

          // Captcha xato bo'lsa, qayta urinish
          if (loginResult.errors?.captchaInputText) {
            logger.info({ attempt }, 'Captcha incorrect, retrying');
            if (userId) {
              await this.cacheService.deleteSession(userId);
            }
            continue;
          }

          // Login muvaffaqiyatli
          const devamEdebilir = loginResult.donusDegerleri?.devamEdebilir || 
                               loginResult.result?.donusDegerleri?.devamEdebilir;

          if (devamEdebilir) {
            // 5. Status olish
            const status = await this.sessionService.getStatus(session);
            
            const result: RandevuStatus = {
              success: true,
              ...status,
              attempts: attempt
            };
            
            // 6. Natijani cache'ga saqlash
            await this.cacheService.cacheResult(data.basvuruNo, checkType, result);
            
            Sentry.addBreadcrumb({
              category: 'randevu',
              message: 'Randevu check successful',
              level: 'info',
              data: { attempts: attempt, ...status }
            });
            
            return result;
          } else {
            logger.warn({ loginResult }, 'Login failed - invalid credentials');
            
            return {
              success: false,
              error: RANDEVU_MESSAGES.INVALID_CREDENTIALS,
              attempts: attempt
            };
          }
        } catch (error) {
          logger.error({ error, attempt }, 'Attempt failed');
          
          if (attempt >= maxAttempts) {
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
      
      logger.error({ error }, 'Randevu check failed');
      
      return {
        success: false,
        error: error instanceof Error ? error.message : RANDEVU_MESSAGES.UNKNOWN_ERROR,
        attempts: attempt
      };
    }
  }
}
