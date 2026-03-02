import { request } from 'undici';
import { parse } from 'node-html-parser';
import sharp from 'sharp';
import { LRUCache } from 'lru-cache';
import pRetry, { AbortError } from 'p-retry';
import Piscina from 'piscina';

// Types
interface ApplicationData {
  basvuruNo: string;
  cepTelefonu: string;
  eposta: string;
  yabanciKimlikNo: string;
  pasaportBelgeNo: string;
}

interface CookieStore {
  [key: string]: string;
}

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

interface SessionData {
  cookies: CookieStore;
  csrfToken: string;
  captchaDeText: string;
  captchaSrc: string;
}

interface CaptchaSolveResult {
  text: string;
  sessionIndex: number;
  time: number;
}

// OpenRouter API keys - bir nechta token qo'shish mumkin
const OPENROUTER_API_KEYS = [
  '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',
  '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',
  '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',
  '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'
];

// Hozirgi API key index
let currentKeyIndex = 0;

// Keyingi API key'ga o'tish
function rotateApiKey(): string {
  currentKeyIndex = (currentKeyIndex + 1) % OPENROUTER_API_KEYS.length;
  console.log(`🔄 API key o'zgartirildi: ${currentKeyIndex + 1}/${OPENROUTER_API_KEYS.length}`);
  return OPENROUTER_API_KEYS[currentKeyIndex];
}

// Hozirgi API key'ni olish
function getCurrentApiKey(): string {
  return OPENROUTER_API_KEYS[currentKeyIndex];
}

// Ma'lumotlar
const DATA: ApplicationData = {
  basvuruNo: '2026-11-0040386',
  cepTelefonu: '(501) 008-88-01',
  eposta: '',
  yabanciKimlikNo: '',
  pasaportBelgeNo: 'FA9081227'
};

// LRU Cache - session va token'larni saqlash
const cache = new LRUCache<string, SessionData>({
  max: 100,
  ttl: 1000 * 60 * 5, // 5 daqiqa
});

// Parallel sessions soni (1 ta - API limit tejash uchun)
const PARALLEL_SESSIONS = 1;

// Cookie parsing
function parseCookies(setCookieHeaders: string[] | undefined): CookieStore {
  const cookies: CookieStore = {};
  if (!setCookieHeaders) return cookies;
  
  setCookieHeaders.forEach((cookie: string) => {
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

function getCookieString(cookies: CookieStore): string {
  return Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ');
}

// Session yaratish (undici bilan)
async function createSession(): Promise<SessionData> {
  const startTime = performance.now();
  
  const response = await request('https://e-ikamet.goc.gov.tr/Ikamet/DevamEdenBasvuruGiris', {
    method: 'GET',
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Firefox/121.0'
    }
  });
  
  const html = await response.body.text();
  const cookies = parseCookies(response.headers['set-cookie'] as string[]);
  const root = parse(html);
  
  const csrfToken = root.querySelector('input[name="__RequestVerificationToken"]')?.getAttribute('value') || '';
  const captchaSrc = root.querySelector('#CaptchaImage')?.getAttribute('src') || '';
  const captchaDeText = root.querySelector('#CaptchaDeText')?.getAttribute('value') || '';
  
  const sessionData: SessionData = {
    cookies,
    csrfToken,
    captchaDeText,
    captchaSrc
  };
  
  const time = performance.now() - startTime;
  console.log(`✅ Session yaratildi: ${time.toFixed(0)}ms`);
  
  return sessionData;
}

// Captcha rasmini yuklash
async function loadCaptcha(session: SessionData): Promise<Buffer> {
  const captchaPath = session.captchaSrc.replace('https://e-ikamet.goc.gov.tr', '');
  
  const response = await request(`https://e-ikamet.goc.gov.tr${captchaPath}`, {
    method: 'GET',
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Firefox/121.0',
      'Cookie': getCookieString(session.cookies),
      'Referer': 'https://e-ikamet.goc.gov.tr/Ikamet/DevamEdenBasvuruGiris'
    }
  });
  
  return Buffer.from(await response.body.arrayBuffer());
}

// AI bilan captcha yechish
async function solveCaptchaWithAI(gifBuffer: Buffer, retryCount = 0): Promise<string | null> {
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
        'Authorization': `Bearer ${getCurrentApiKey()}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'http://localhost',
        'X-Title': 'Captcha Solver'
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
        
        console.log('⚠️ API limit tugadi yoki provider xatosi');
        
        // Agar barcha key'lar sinab ko'rilmagan bo'lsa
        if (retryCount < OPENROUTER_API_KEYS.length - 1) {
          rotateApiKey();
          console.log('🔄 Boshqa API key bilan qayta urinish...');
          return await solveCaptchaWithAI(gifBuffer, retryCount + 1);
        } else {
          console.log('\n❌❌❌ BARCHA API KEY\'LARDA LIMIT TUGADI ❌❌❌');
          console.log('⏸️  Iltimos, biroz kutib qayta urinib ko\'ring yoki yangi API key qo\'shing.\n');
          return null; // Xatolik chiqarmasdan null qaytaramiz
        }
      }
      
      throw new Error(errorMsg);
    }
    
    let result = data.choices[0].message.content.trim().replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    
    if (result.length > 8) result = result.substring(0, 8);
    
    return result;
  } catch (error) {
    const err = error as Error;
    
    // Network xatosi yoki boshqa xatolar
    if (err.message.includes('socket') || err.message.includes('network')) {
      console.log('⚠️ Network xatosi, qayta urinish...');
      
      if (retryCount < OPENROUTER_API_KEYS.length - 1) {
        rotateApiKey();
        return await solveCaptchaWithAI(gifBuffer, retryCount + 1);
      }
    }
    
    throw error;
  }
}

// Parallel captcha yechish
async function solveParallelCaptchas(sessions: SessionData[]): Promise<CaptchaSolveResult | null> {
  console.log(`\n🔄 ${sessions.length} ta parallel captcha yechilmoqda...`);
  
  const promises = sessions.map(async (session, index) => {
    const startTime = performance.now();
    try {
      const captchaBuffer = await loadCaptcha(session);
      const captchaText = await solveCaptchaWithAI(captchaBuffer);
      
      // Agar API limit tugagan bo'lsa (null qaytsa)
      if (captchaText === null) {
        return null;
      }
      
      const time = performance.now() - startTime;
      
      console.log(`✅ Session ${index + 1}: ${captchaText} (${time.toFixed(0)}ms)`);
      
      return {
        text: captchaText,
        sessionIndex: index,
        time
      };
    } catch (error) {
      console.log(`❌ Session ${index + 1} xato:`, (error as Error).message);
      throw error;
    }
  });
  
  // Birinchi muvaffaqiyatli natijani qaytarish
  const result = await Promise.race(promises);
  return result;
}

// Login qilish
async function login(session: SessionData, captchaText: string): Promise<LoginResponse> {
  const formData = JSON.stringify({
    'basvuruNo': DATA.basvuruNo,
    'cepTelefon': DATA.cepTelefonu,
    'ePosta': DATA.eposta || null,
    'yabanciKimlikNo': DATA.yabanciKimlikNo || null,
    'pasaportBelgeNo': DATA.pasaportBelgeNo,
    'islemTur': -1,
    'CaptchaInputText': captchaText,
    'CaptchaDeText': session.captchaDeText
  });
  
  const response = await request('https://e-ikamet.goc.gov.tr/Ikamet/DevamEdenBasvuruGiris/Ara', {
    method: 'POST',
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      'Cookie': getCookieString(session.cookies),
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(formData).toString(),
      'Origin': 'https://e-ikamet.goc.gov.tr',
      'Referer': 'https://e-ikamet.goc.gov.tr/',
      'X-Requested-With': 'XMLHttpRequest',
      '__requestverificationtoken': session.csrfToken,
      'Accept': '*/*'
    },
    body: formData
  });
  
  // Login'dan keyin yangi cookie'larni yangilash
  const newCookies = parseCookies(response.headers['set-cookie'] as string[]);
  Object.assign(session.cookies, newCookies);
  
  console.log('🍪 Cookies after login:', getCookieString(session.cookies));
  
  const resultJson = await response.body.text();
  return JSON.parse(resultJson) as LoginResponse;
}

// HTML entities decode
function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&#(\d+);/g, (match, dec) => String.fromCharCode(parseInt(dec)))
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#x([0-9a-f]+);/gi, (match, hex) => String.fromCharCode(parseInt(hex, 16)));
}

// Status olish
async function getStatus(session: SessionData): Promise<void> {
  console.log('\n📄 Status sahifasi yuklanmoqda...');
  
  try {
    // Birinchi sahifa - undici avtomatik redirect qiladi
    const optionsRes = await request('https://e-ikamet.goc.gov.tr/Ikamet/DevamEdenBasvuruSecenekler', {
      method: 'GET',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Firefox/121.0',
        'Cookie': getCookieString(session.cookies),
        'Referer': 'https://e-ikamet.goc.gov.tr/Ikamet/DevamEdenBasvuruGiris'
      }
    });
    
    console.log('📡 Options Response Status:', optionsRes.statusCode);
    
    const optionsHtml = await optionsRes.body.text();
    
    // Agar sahifa allaqachon status sahifasi bo'lsa (redirect bo'lgan)
    if (optionsHtml.includes('Başvuru Durumunuz') || optionsHtml.includes('İkamet İzni Türü')) {
      console.log('✅ Status sahifasi to\'g\'ridan-to\'g\'ri olindi (redirect bo\'ldi)');
      await parseStatusPage(optionsHtml);
      return;
    }
    
    // HTML body dan basvuruKayitNo qidirish
    console.log('📡 Options Response Body:', optionsHtml.substring(0, 500));
    const hrefMatch = optionsHtml.match(/href="[^"]*basvuruKayitNo=(\d+)/);
    
    if (hrefMatch) {
      const basvuruKayitNo = hrefMatch[1];
      console.log('📋 HTML body dan topildi: basvuruKayitNo=' + basvuruKayitNo);
      
      // Asosiy status sahifasini olish
      const statusRes = await request(`https://e-ikamet.goc.gov.tr/Ikamet/BasvuruDurum?basvuruKayitNo=${basvuruKayitNo}`, {
        method: 'GET',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Firefox/121.0',
          'Cookie': getCookieString(session.cookies),
          'Referer': 'https://e-ikamet.goc.gov.tr/Ikamet/DevamEdenBasvuruSecenekler'
        }
      });
      
      const statusHtml = await statusRes.body.text();
      console.log('✅ Status sahifasi olindi');
      await parseStatusPage(statusHtml);
    } else {
      console.log('⚠️ basvuruKayitNo topilmadi');
      console.log('Options status:', optionsRes.statusCode);
      const fs = await import('fs');
      fs.writeFileSync('options.html', optionsHtml);
      
      // Options sahifasini ham parse qilib ko'ramiz
      await parseStatusPage(optionsHtml);
    }
    
  } catch (error) {
    console.error('❌ Status olishda xatolik:', (error as Error).message);
  }
}

// Status sahifasini parse qilish
async function parseStatusPage(statusHtml: string): Promise<void> {
  const fs = await import('fs');
  fs.writeFileSync('status.html', statusHtml);
  console.log('📁 Status sahifasi status.html fayliga saqlandi');
  
  console.log('\n========== BAŞVURU DURUMU ==========\n');
  
  // Başvuru holati
  const durumMatch = statusHtml.match(/txt-md[^>]*>([^<]+)</);
  if (durumMatch) {
    console.log('📋 Holat:', decodeHtmlEntities(durumMatch[1].trim()));
  }
  
  // İkamet İzni Türü
  const turMatch = statusHtml.match(/Type of Residence Permit[\s\S]*?form-control-label[^>]*>([^<]+)/i) ||
                   statusHtml.match(/İkamet İzni Türü[\s\S]*?form-control-label[^>]*>([^<]+)/i);
  if (turMatch) {
    console.log('📋 İkamet İzni Türü:', decodeHtmlEntities(turMatch[1].trim()));
  }
  
  // Muddat
  const tarihMatch = statusHtml.match(/Starting-Ending dates[\s\S]*?form-control-label[^>]*>([^<]+)/i) ||
                    statusHtml.match(/Başlangıç - Bitiş[\s\S]*?form-control-label[^>]*>([^<]+)/i);
  if (tarihMatch) {
    console.log('📋 Muddat:', decodeHtmlEntities(tarihMatch[1].trim()));
  }
  
  // PTT Barkod
  const pttMatch = statusHtml.match(/PTT Barkod[\s\S]*?form-control-label[^>]*>([^<]+)/i);
  if (pttMatch) {
    console.log('📋 PTT Barkod No:', decodeHtmlEntities(pttMatch[1].trim()));
  }
  
  console.log('\n=====================================');
}

// Main function
(async (): Promise<void> => {
  try {
    console.log('🚀 Optimizatsiyalangan rejim (Parallel + HTTP/2 + Caching)\n');
    
    const totalStartTime = performance.now();
    let attempt = 0;
    
    while (true) {
      attempt++;
      const attemptStartTime = performance.now();
      console.log(`\n========== Urinish ${attempt} ==========\n`);
      
      try {
        // 1. Session yaratish
        console.log(`📄 Session yaratilmoqda...`);
        const session = await createSession();
        
        // 2. Captcha yechish
        console.log(`\n🔄 Captcha yechilmoqda...`);
        const captchaStartTime = performance.now();
        const captchaBuffer = await loadCaptcha(session);
        const captchaText = await solveCaptchaWithAI(captchaBuffer);
        
        // Agar API limit tugagan bo'lsa
        if (captchaText === null) {
          console.log('🛑 Dastur to\'xtatildi. API limit tugagandan keyin qayta ishga tushiring.');
          process.exit(0);
        }
        
        const captchaTime = performance.now() - captchaStartTime;
        console.log(`✅ Captcha: ${captchaText} (${captchaTime.toFixed(0)}ms)`);
        
        // 3. Login qilish (p-retry bilan)
        console.log('\n📤 Form yuborilmoqda...');
        const loginStartTime = performance.now();
        
        const result = await pRetry(
          async () => {
            const loginResult = await login(session, captchaText);
            
            // Agar captcha xato bo'lsa, retry qilmaslik
            if (loginResult.errors?.captchaInputText) {
              const error = new Error('Captcha xato') as Error & { name: string };
              error.name = 'AbortError';
              throw error;
            }
            
            return loginResult;
          },
          {
            retries: 2,
            onFailedAttempt: (error: { attemptNumber: number; error: unknown }) => {
              console.log(`⚠️ Login urinish ${error.attemptNumber} xato: ${error.error}`);
            }
          }
        );
        
        const loginTime = performance.now() - loginStartTime;
        console.log(`⏱️  Login: ${loginTime.toFixed(0)}ms`);
        
        const devamEdebilir = result.donusDegerleri?.devamEdebilir || result.result?.donusDegerleri?.devamEdebilir;
        
        if (devamEdebilir) {
          console.log('\n✅✅✅ MUVAFFAQIYATLI! Login o\'tdi. ✅✅✅');
          
          const statusStartTime = performance.now();
          await getStatus(session);
          const statusTime = performance.now() - statusStartTime;
          
          const attemptTime = performance.now() - attemptStartTime;
          const totalTime = performance.now() - totalStartTime;
          
          console.log(`\n⏱️  URINISH VAQTI: ${attemptTime.toFixed(0)}ms (${(attemptTime / 1000).toFixed(2)}s)`);
          console.log(`⏱️  JAMI VAQT: ${totalTime.toFixed(0)}ms (${(totalTime / 1000).toFixed(2)}s)`);
          console.log(`📊 Urinishlar soni: ${attempt}`);
          
          // Batafsil statistika
          const sessionTime = performance.now() - attemptStartTime - captchaTime - loginTime - statusTime;
          console.log('\n========== BATAFSIL STATISTIKA ==========');
          console.log(`📄 Session yaratish: ${sessionTime.toFixed(0)}ms (${(sessionTime / attemptTime * 100).toFixed(1)}%)`);
          console.log(`🤖 AI captcha yechish: ${captchaTime.toFixed(0)}ms (${(captchaTime / attemptTime * 100).toFixed(1)}%) ${captchaTime > attemptTime * 0.7 ? '⚠️ ENG SEKIN' : ''}`);
          console.log(`📤 Form yuborish: ${loginTime.toFixed(0)}ms (${(loginTime / attemptTime * 100).toFixed(1)}%)`);
          console.log(`📄 Status olish: ${statusTime.toFixed(0)}ms (${(statusTime / attemptTime * 100).toFixed(1)}%)`);
          console.log('=========================================\n');
          
          break;
        } else if (result.errors?.captchaInputText) {
          const attemptTime = performance.now() - attemptStartTime;
          console.log('❌ Captcha xato, qayta urinish...');
          console.log(`⏱️  Urinish vaqti: ${attemptTime.toFixed(0)}ms (${(attemptTime / 1000).toFixed(2)}s)`);
          continue;
        } else {
          console.log('❌ Boshqa xatolik:', result);
          break;
        }
      } catch (error) {
        const err = error as Error & { name?: string };
        if (err.name === 'AbortError' || err.message === 'Captcha xato') {
          const attemptTime = performance.now() - attemptStartTime;
          console.log('❌ Captcha xato, qayta urinish...');
          console.log(`⏱️  Urinish vaqti: ${attemptTime.toFixed(0)}ms (${(attemptTime / 1000).toFixed(2)}s)`);
          continue;
        }
        throw error;
      }
    }
  } catch (error) {
    const err = error as Error;
    console.error('❌ Xatolik:', err.message);
    console.error(err.stack);
  }
})();
