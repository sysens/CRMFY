/**
 * Session Service
 * 
 * E-ikamet session boshqaruvi
 */

import { injectable } from 'tsyringe';
import { request } from 'undici';
import { parse } from 'node-html-parser';
import { logger } from '@/lib/server/logger';
import { RANDEVU_ENDPOINTS, RANDEVU_MESSAGES } from './constants';
import type { RandevuCheckData } from './randevu.service';

export interface SessionData {
  cookies: CookieStore;
  csrfToken: string;
  captchaDeText: string;
  captchaSrc: string;
}

interface CookieStore {
  [key: string]: string;
}

interface LoginResponse {
  donusDegerleri?: {
    devamEdebilir: boolean;
  };
  result?: {
    donusDegerleri?: {
      devamEdebilir: boolean;
    };
  };
  errors?: {
    captchaInputText?: string[];
  };
}

@injectable()
export class SessionService {
  private readonly BASE_URL = 'https://e-ikamet.goc.gov.tr';
  private readonly USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Firefox/121.0';

  /**
   * Session yaratish
   */
  async createSession(signal: AbortSignal): Promise<SessionData> {
    const startTime = performance.now();

    const response = await request(`${this.BASE_URL}${RANDEVU_ENDPOINTS.LOGIN}`, {
      method: 'GET',
      headers: {
        'User-Agent': this.USER_AGENT
      },
      signal
    }).catch((error: unknown) => {
      logger.error({ err: error }, 'e-ikamet login page request failed');
      throw new Error(RANDEVU_MESSAGES.SITE_UNAVAILABLE);
    });

    const html = await response.body.text();
    const cookies = this.parseCookies(response.headers['set-cookie'] as string[]);
    const root = parse(html);

    const csrfToken = root.querySelector('input[name="__RequestVerificationToken"]')?.getAttribute('value') || '';
    const captchaSrc = root.querySelector('#CaptchaImage')?.getAttribute('src') || '';
    const captchaDeText = root.querySelector('#CaptchaDeText')?.getAttribute('value') || '';

    // Xato sahifasida captcha bo'lmaydi — buni "captcha yechilmadi" deb ko'rsatib bo'lmaydi
    if (response.statusCode !== 200 || !captchaSrc) {
      logger.error({ statusCode: response.statusCode, hasCaptcha: Boolean(captchaSrc) }, 'e-ikamet login page unavailable');
      throw new Error(RANDEVU_MESSAGES.SITE_UNAVAILABLE);
    }

    const sessionData: SessionData = {
      cookies,
      csrfToken,
      captchaDeText,
      captchaSrc
    };

    const time = performance.now() - startTime;
    logger.info({ time }, 'Session created');

    return sessionData;
  }

  /**
   * Login qilish
   */
  async login(
    session: SessionData,
    captchaText: string,
    data: RandevuCheckData,
    signal: AbortSignal
  ): Promise<LoginResponse> {
    const formData = JSON.stringify({
      'basvuruNo': data.basvuruNo,
      'cepTelefon': data.cepTelefonu || '',
      'ePosta': data.eposta || null,
      'yabanciKimlikNo': data.yabanciKimlikNo || null,
      'pasaportBelgeNo': data.pasaportBelgeNo,
      'islemTur': -1,
      'CaptchaInputText': captchaText,
      'CaptchaDeText': session.captchaDeText
    });

    const response = await request(`${this.BASE_URL}/Ikamet/DevamEdenBasvuruGiris/Ara`, {
      method: 'POST',
      headers: {
        'User-Agent': this.USER_AGENT,
        'Cookie': this.getCookieString(session.cookies),
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(formData).toString(),
        'Origin': this.BASE_URL,
        'Referer': `${this.BASE_URL}/`,
        'X-Requested-With': 'XMLHttpRequest',
        '__requestverificationtoken': session.csrfToken,
        'Accept': '*/*'
      },
      body: formData,
      signal
    });

    // Yangi cookie'larni yangilash
    const newCookies = this.parseCookies(response.headers['set-cookie'] as string[]);
    Object.assign(session.cookies, newCookies);

    const resultJson = await response.body.text();
    return JSON.parse(resultJson) as LoginResponse;
  }

  /**
   * Status olish
   */
  async getStatus(session: SessionData, signal: AbortSignal): Promise<{
    status?: string;
    permitType?: string;
    dates?: string;
    pttBarcode?: string;
  }> {
    const optionsRes = await request(`${this.BASE_URL}/Ikamet/DevamEdenBasvuruSecenekler`, {
      method: 'GET',
      headers: {
        'User-Agent': this.USER_AGENT,
        'Cookie': this.getCookieString(session.cookies),
        'Referer': `${this.BASE_URL}/Ikamet/DevamEdenBasvuruGiris`
      },
      signal
    });

    const optionsHtml = await optionsRes.body.text();

    // Agar sahifa allaqachon status sahifasi bo'lsa
    if (optionsHtml.includes('Başvuru Durumunuz') || optionsHtml.includes('İkamet İzni Türü')) {
      return this.parseStatusPage(optionsHtml);
    }

    // basvuruKayitNo qidirish
    const hrefMatch = optionsHtml.match(/href="[^"]*basvuruKayitNo=(\d+)/);

    if (hrefMatch) {
      const basvuruKayitNo = hrefMatch[1];

      const statusRes = await request(`${this.BASE_URL}/Ikamet/BasvuruDurum?basvuruKayitNo=${basvuruKayitNo}`, {
        method: 'GET',
        headers: {
          'User-Agent': this.USER_AGENT,
          'Cookie': this.getCookieString(session.cookies),
          'Referer': `${this.BASE_URL}/Ikamet/DevamEdenBasvuruSecenekler`
        },
        signal
      });

      const statusHtml = await statusRes.body.text();
      return this.parseStatusPage(statusHtml);
    }

    return this.parseStatusPage(optionsHtml);
  }

  /**
   * Status sahifasini parse qilish
   */
  private parseStatusPage(statusHtml: string): {
    status?: string;
    permitType?: string;
    dates?: string;
    pttBarcode?: string;
  } {
    const result: {
      status?: string;
      permitType?: string;
      dates?: string;
      pttBarcode?: string;
    } = {};

    // Başvuru holati
    const durumMatch = statusHtml.match(/txt-md[^>]*>([^<]+)</);
    if (durumMatch) {
      result.status = this.decodeHtmlEntities(durumMatch[1].trim());
    }

    // İkamet İzni Türü
    const turMatch = statusHtml.match(/Type of Residence Permit[\s\S]*?form-control-label[^>]*>([^<]+)/i) ||
                     statusHtml.match(/İkamet İzni Türü[\s\S]*?form-control-label[^>]*>([^<]+)/i);
    if (turMatch) {
      result.permitType = this.decodeHtmlEntities(turMatch[1].trim());
    }

    // Muddat
    const tarihMatch = statusHtml.match(/Starting-Ending dates[\s\S]*?form-control-label[^>]*>([^<]+)/i) ||
                      statusHtml.match(/Başlangıç - Bitiş[\s\S]*?form-control-label[^>]*>([^<]+)/i);
    if (tarihMatch) {
      result.dates = this.decodeHtmlEntities(tarihMatch[1].trim());
    }

    // PTT Barkod
    const pttMatch = statusHtml.match(/PTT Barkod[\s\S]*?form-control-label[^>]*>([^<]+)/i);
    if (pttMatch) {
      result.pttBarcode = this.decodeHtmlEntities(pttMatch[1].trim());
    }

    return result;
  }

  /**
   * Cookie parsing
   */
  private parseCookies(setCookieHeaders: string | string[] | undefined): CookieStore {
    const cookies: CookieStore = {};
    if (!setCookieHeaders) return cookies;

    const headersArray = Array.isArray(setCookieHeaders) ? setCookieHeaders : [setCookieHeaders];
    
    headersArray.forEach((cookie: string) => {
      const [nameValue] = cookie.split(';');
      const eqIndex = nameValue.indexOf('=');
      if (eqIndex > 0) {
        const name = nameValue.substring(0, eqIndex).trim();
        const value = nameValue.substring(eqIndex + 1).trim();
        cookies[name] = value;
      }
    });

    return cookies;
  }

  /**
   * Cookie string yaratish
   */
  private getCookieString(cookies: CookieStore): string {
    return Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ');
  }

  /**
   * HTML entities decode
   */
  private decodeHtmlEntities(text: string): string {
    return text
      .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(parseInt(dec)))
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  }
}
