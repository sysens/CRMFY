/**
 * Captcha Service
 * 
 * AI yordamida captcha yechish xizmati
 */

import { injectable } from 'tsyringe';
import { request } from 'undici';
import sharp from 'sharp';
import { logger } from '@/lib/server/logger';
import type { SessionData } from './session.service';

interface OpenRouterMessage {
  role: 'user' | 'assistant' | 'system';
  content: Array<{
    type: 'text' | 'image_url';
    text?: string;
    image_url?: {
      url: string;
    };
  }>;
}

interface OpenRouterRequest {
  model: string;
  messages: OpenRouterMessage[];
  max_tokens: number;
}

interface OpenRouterResponse {
  choices: Array<{
    message: {
      content: string;
    };
  }>;
  error?: {
    message: string;
  };
}

/**
 * Captcha'ni uchinchi tomon LLM (OpenRouter) orqali yechish faqat
 * RANDEVU_CAPTCHA_SOLVER_ENABLED=true bo'lganda ishlaydi (default: o'chirilgan).
 * LLM'ga faqat captcha rasmi yuboriladi — ariza/pasport ma'lumotlari yuborilmaydi.
 */
export function isCaptchaSolverEnabled(): boolean {
  return process.env.RANDEVU_CAPTCHA_SOLVER_ENABLED?.trim().toLowerCase() === 'true';
}

@injectable()
export class CaptchaService {
  private readonly BASE_URL = 'https://e-ikamet.goc.gov.tr';
  private readonly USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Firefox/121.0';
  private static failedKeyIndices: Set<number> = new Set();
  private static lastResetTime: number = 0;
  private static readonly RESET_INTERVAL_MS = 10 * 60 * 1000;
  private static lastApiKeysHash: string = '';

  constructor() {}

  private getApiKeys(): string[] {
    const apiKeys = process.env.OPENROUTER_API_KEYS;
    if (!apiKeys) {
      throw new Error('OPENROUTER_API_KEYS environment variable is not set');
    }
    return apiKeys.split(',').map(key => key.trim()).filter(key => key.length > 0);
  }

  private resetFailedKeysIfNeeded(): void {
    const now = Date.now();
    const currentKeysHash = process.env.OPENROUTER_API_KEYS || '';
    
    if (currentKeysHash !== CaptchaService.lastApiKeysHash) {
      CaptchaService.failedKeyIndices.clear();
      CaptchaService.lastApiKeysHash = currentKeysHash;
      CaptchaService.lastResetTime = now;
      logger.info('API keys changed - resetting all failed keys');
      return;
    }
    
    if (now - CaptchaService.lastResetTime > CaptchaService.RESET_INTERVAL_MS) {
      CaptchaService.failedKeyIndices.clear();
      CaptchaService.lastResetTime = now;
      logger.info('Reset failed API keys - starting fresh');
    }
  }

  /**
   * Captcha yechish
   */
  async solveCaptcha(session: SessionData, signal: AbortSignal): Promise<string | null> {
    if (!isCaptchaSolverEnabled()) {
      logger.warn('Captcha solver disabled (RANDEVU_CAPTCHA_SOLVER_ENABLED != true)');
      return null;
    }

    try {
      // 1. Captcha rasmini yuklash
      const captchaBuffer = await this.loadCaptcha(session, signal);

      // 2. AI bilan yechish
      const captchaText = await this.solveCaptchaWithAI(captchaBuffer, signal);

      return captchaText;
    } catch (error) {
      logger.error({ err: error }, 'Captcha solving failed');
      return null;
    }
  }

  /**
   * Captcha rasmini yuklash
   */
  private async loadCaptcha(session: SessionData, signal: AbortSignal): Promise<Buffer> {
    const captchaPath = session.captchaSrc.replace(this.BASE_URL, '');
    // Faqat e-ikamet domenidagi nisbiy yo'l (session cookie'lari boshqa hostga ketmasin).
    if (!captchaPath.startsWith('/') || captchaPath.startsWith('//') || captchaPath.includes('@')) {
      throw new Error('Unexpected captcha image path');
    }

    const response = await request(`${this.BASE_URL}${captchaPath}`, {
      method: 'GET',
      headers: {
        'User-Agent': this.USER_AGENT,
        'Cookie': this.getCookieString(session.cookies),
        'Referer': `${this.BASE_URL}/Ikamet/DevamEdenBasvuruGiris`
      },
      signal
    });

    return Buffer.from(await response.body.arrayBuffer());
  }

  /**
   * AI bilan captcha yechish - barcha API key'larni ketma-ket sinab ko'radi
   */
  private async solveCaptchaWithAI(gifBuffer: Buffer, signal: AbortSignal): Promise<string | null> {
    const pngBuffer = await sharp(gifBuffer).png().toBuffer();
    const base64Image = pngBuffer.toString('base64');

    const requestBody: OpenRouterRequest = {
      model: 'google/gemma-3-27b-it:free',
      messages: [{
        role: 'user',
        content: [
          {
            type: 'text',
            text: 'Bu captcha rasmini diqqat bilan o\'qi, Rasmda AYNAN 8 ta harf bor. Har bir harfni aniq yoz. Javobda FAQAT 8 ta harfni yoz, ortiq yoki kam emas. Katta harflar bilan yoz. Hech qanday izoh yozma.'
          },
          {
            type: 'image_url',
            image_url: { url: `data:image/png;base64,${base64Image}` }
          }
        ]
      }],
      max_tokens: 20
    };

    this.resetFailedKeysIfNeeded();
    const apiKeys = this.getApiKeys();
    
    logger.info({ 
      totalKeys: apiKeys.length, 
      failedKeys: CaptchaService.failedKeyIndices.size 
    }, 'Starting captcha solve with available API keys');

    for (let keyIndex = 0; keyIndex < apiKeys.length; keyIndex++) {
      if (CaptchaService.failedKeyIndices.has(keyIndex)) {
        logger.debug({ keyIndex }, 'Skipping failed key');
        continue;
      }

      const currentKey = apiKeys[keyIndex];
      logger.info({ keyIndex, maskedKey: this.maskApiKey(currentKey) }, 'Trying API key');

      try {
        const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${currentKey}`,
            'Content-Type': 'application/json',
            'HTTP-Referer': process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000',
            'X-Title': 'CRMFY Captcha Solver'
          },
          body: JSON.stringify(requestBody),
          signal
        });

        const data = await response.json() as OpenRouterResponse;

        const errorMsg = data.error?.message || '';
        const statusCode = response.status;

        if (!response.ok || data.error) {
          const normalizedMsg = errorMsg.toLowerCase();
          const isRateLimit =
            statusCode === 429 ||
            statusCode === 402 ||
            statusCode === 403 ||
            normalizedMsg.includes('rate limit') ||
            normalizedMsg.includes('too many requests') ||
            normalizedMsg.includes('quota') ||
            normalizedMsg.includes('limit') ||
            normalizedMsg.includes('exceeded') ||
            normalizedMsg.includes('insufficient');

          const isInvalidKey =
            normalizedMsg.includes('invalid api key') ||
            normalizedMsg.includes('invalid api-key') ||
            normalizedMsg.includes('unauthorized') ||
            normalizedMsg.includes('forbidden');

          if (isRateLimit || isInvalidKey) {
            logger.warn({ keyIndex, statusCode, errorMsg }, 'API key unavailable, marking as failed');
            CaptchaService.failedKeyIndices.add(keyIndex);
            continue;
          }

          logger.error({ keyIndex, statusCode, errorMsg }, 'API error (not rate limit)');
          continue;
        }

        let result = data.choices[0].message.content.trim().replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
        if (result.length > 8) result = result.substring(0, 8);

        logger.info({ captchaLength: result.length, keyIndex }, 'Captcha solved successfully');
        return result;

      } catch (error) {
        const err = error as Error;
        logger.error({ keyIndex, error: err.message }, 'Request failed');
        
        if (err.message.includes('socket') || err.message.includes('network') || err.message.includes('ECONNRESET')) {
          await new Promise(resolve => setTimeout(resolve, 1000));
        }
        continue;
      }
    }

    logger.error({ 
      totalKeys: apiKeys.length, 
      failedKeys: CaptchaService.failedKeyIndices.size 
    }, 'All API keys exhausted');
    return null;
  }

  private maskApiKey(key: string): string {
    if (key.length < 15) return '***';
    return '***' + key.substring(key.length - 4);
  }

  /**
   * Cookie string yaratish
   */
  private getCookieString(cookies: Record<string, string>): string {
    return Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ');
  }
}
