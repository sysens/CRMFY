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

@injectable()
export class CaptchaService {
  private readonly BASE_URL = 'https://e-ikamet.goc.gov.tr';
  private readonly USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Firefox/121.0';
  private readonly OPENROUTER_API_KEYS: string[];
  private currentKeyIndex = 0;

  constructor() {
    // Environment variable'dan API key'larni olish
    const apiKeys = process.env.OPENROUTER_API_KEYS;
    if (!apiKeys) {
      throw new Error('OPENROUTER_API_KEYS environment variable is not set');
    }
    this.OPENROUTER_API_KEYS = apiKeys.split(',').map(key => key.trim());
    logger.info({ keyCount: this.OPENROUTER_API_KEYS.length }, 'Captcha service initialized');
  }

  /**
   * Captcha yechish
   */
  async solveCaptcha(session: SessionData): Promise<string | null> {
    try {
      // 1. Captcha rasmini yuklash
      const captchaBuffer = await this.loadCaptcha(session);

      // 2. AI bilan yechish
      const captchaText = await this.solveCaptchaWithAI(captchaBuffer);

      return captchaText;
    } catch (error) {
      logger.error({ error }, 'Captcha solving failed');
      return null;
    }
  }

  /**
   * Captcha rasmini yuklash
   */
  private async loadCaptcha(session: SessionData): Promise<Buffer> {
    const captchaPath = session.captchaSrc.replace(this.BASE_URL, '');

    const response = await request(`${this.BASE_URL}${captchaPath}`, {
      method: 'GET',
      headers: {
        'User-Agent': this.USER_AGENT,
        'Cookie': this.getCookieString(session.cookies),
        'Referer': `${this.BASE_URL}/Ikamet/DevamEdenBasvuruGiris`
      }
    });

    return Buffer.from(await response.body.arrayBuffer());
  }

  /**
   * AI bilan captcha yechish
   */
  private async solveCaptchaWithAI(gifBuffer: Buffer, retryCount = 0): Promise<string | null> {
    // GIF ni PNG ga convert qilish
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

    try {
      const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${this.getCurrentApiKey()}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000',
          'X-Title': 'EduCRM Captcha Solver'
        },
        body: JSON.stringify(requestBody)
      });

      const data = await response.json() as OpenRouterResponse;

      // Limit tugadi yoki provider xatosi
      if (data.error) {
        const errorMsg = data.error.message || JSON.stringify(data.error);

        // Rate limit yoki provider xatosi
        if (errorMsg.includes('rate limit') ||
            errorMsg.includes('Provider returned error') ||
            errorMsg.includes('limit') ||
            errorMsg.includes('quota')) {

          logger.warn({ retryCount, keyIndex: this.currentKeyIndex }, 'API limit reached');

          // Agar barcha key'lar sinab ko'rilmagan bo'lsa
          if (retryCount < this.OPENROUTER_API_KEYS.length - 1) {
            this.rotateApiKey();
            logger.info({ newKeyIndex: this.currentKeyIndex }, 'Rotating to next API key');
            return await this.solveCaptchaWithAI(gifBuffer, retryCount + 1);
          } else {
            logger.error('All API keys exhausted');
            return null;
          }
        }

        throw new Error(errorMsg);
      }

      let result = data.choices[0].message.content.trim().replace(/[^a-zA-Z0-9]/g, '').toUpperCase();

      if (result.length > 8) result = result.substring(0, 8);

      logger.info({ captchaText: result }, 'Captcha solved');

      return result;
    } catch (error) {
      const err = error as Error;

      // Network xatosi
      if (err.message.includes('socket') || err.message.includes('network')) {
        logger.warn({ retryCount }, 'Network error, retrying');

        if (retryCount < this.OPENROUTER_API_KEYS.length - 1) {
          this.rotateApiKey();
          return await this.solveCaptchaWithAI(gifBuffer, retryCount + 1);
        }
      }

      throw error;
    }
  }

  /**
   * Keyingi API key'ga o'tish
   */
  private rotateApiKey(): void {
    this.currentKeyIndex = (this.currentKeyIndex + 1) % this.OPENROUTER_API_KEYS.length;
  }

  /**
   * Hozirgi API key'ni olish
   */
  private getCurrentApiKey(): string {
    return this.OPENROUTER_API_KEYS[this.currentKeyIndex];
  }

  /**
   * API key'ni mask qilish (security uchun)
   */
  private maskApiKey(key: string): string {
    if (key.length < 15) return '***';
    return key.substring(0, 10) + '...' + key.substring(key.length - 4);
  }

  /**
   * Cookie string yaratish
   */
  private getCookieString(cookies: Record<string, string>): string {
    return Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ');
  }
}
