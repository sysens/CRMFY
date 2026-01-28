/**
 * Randevu Cache Service
 * 
 * Redis caching for randevu checks
 */

import { injectable } from 'tsyringe';
import { redis } from '@/lib/server/redis';
import { logger } from '@/lib/server/logger';
import { RANDEVU_CONFIG } from './constants';
import type { SessionData } from './session.service';
import type { RandevuStatus } from './randevu.service';

@injectable()
export class RandevuCacheService {
  private readonly SESSION_PREFIX = 'randevu:session:';
  private readonly RESULT_PREFIX = 'randevu:result:';
  private readonly SESSION_TTL = Math.floor(RANDEVU_CONFIG.SESSION_TIMEOUT_MS / 1000); // seconds
  private readonly RESULT_TTL = 3600; // 1 hour

  /**
   * Session'ni cache'ga saqlash
   */
  async cacheSession(userId: string, session: SessionData): Promise<void> {
    try {
      const key = `${this.SESSION_PREFIX}${userId}`;
      await redis.setex(key, this.SESSION_TTL, JSON.stringify(session));
      logger.debug({ userId }, 'Session cached');
    } catch (error) {
      logger.error({ error, userId }, 'Failed to cache session');
    }
  }

  /**
   * Session'ni cache'dan olish
   */
  async getSession(userId: string): Promise<SessionData | null> {
    try {
      const key = `${this.SESSION_PREFIX}${userId}`;
      const cached = await redis.get<string>(key);
      
      if (!cached || typeof cached !== 'string') {
        return null;
      }

      const session = JSON.parse(cached) as SessionData;
      
      // Session validligini tekshirish
      const now = Date.now();
      const sessionAge = now - session.createdAt;
      
      if (sessionAge >= RANDEVU_CONFIG.SESSION_TIMEOUT_MS) {
        await this.deleteSession(userId);
        return null;
      }

      logger.debug({ userId }, 'Session retrieved from cache');
      return session;
    } catch (error) {
      logger.error({ error, userId }, 'Failed to get session from cache');
      return null;
    }
  }

  /**
   * Session'ni o'chirish
   */
  async deleteSession(userId: string): Promise<void> {
    try {
      const key = `${this.SESSION_PREFIX}${userId}`;
      await redis.del(key);
      logger.debug({ userId }, 'Session deleted from cache');
    } catch (error) {
      logger.error({ error, userId }, 'Failed to delete session from cache');
    }
  }

  /**
   * Randevu check natijasini cache'ga saqlash
   */
  async cacheResult(
    basvuruNo: string,
    checkType: 'email' | 'phone',
    result: RandevuStatus
  ): Promise<void> {
    try {
      const key = `${this.RESULT_PREFIX}${basvuruNo}:${checkType}`;
      await redis.setex(key, this.RESULT_TTL, JSON.stringify(result));
      logger.debug({ basvuruNo, checkType }, 'Result cached');
    } catch (error) {
      logger.error({ error, basvuruNo }, 'Failed to cache result');
    }
  }

  /**
   * Randevu check natijasini cache'dan olish
   */
  async getResult(
    basvuruNo: string,
    checkType: 'email' | 'phone'
  ): Promise<RandevuStatus | null> {
    try {
      const key = `${this.RESULT_PREFIX}${basvuruNo}:${checkType}`;
      const cached = await redis.get<string>(key);
      
      if (!cached || typeof cached !== 'string') {
        return null;
      }

      logger.debug({ basvuruNo, checkType }, 'Result retrieved from cache');
      return JSON.parse(cached) as RandevuStatus;
    } catch (error) {
      logger.error({ error, basvuruNo }, 'Failed to get result from cache');
      return null;
    }
  }

  /**
   * Natijani o'chirish
   */
  async deleteResult(basvuruNo: string, checkType: 'email' | 'phone'): Promise<void> {
    try {
      const key = `${this.RESULT_PREFIX}${basvuruNo}:${checkType}`;
      await redis.del(key);
      logger.debug({ basvuruNo, checkType }, 'Result deleted from cache');
    } catch (error) {
      logger.error({ error, basvuruNo }, 'Failed to delete result from cache');
    }
  }

  /**
   * Barcha cache'ni tozalash
   */
  async clearAll(): Promise<void> {
    try {
      const sessionKeys = await redis.keys(`${this.SESSION_PREFIX}*`);
      const resultKeys = await redis.keys(`${this.RESULT_PREFIX}*`);
      const allKeys = [...sessionKeys, ...resultKeys];

      if (allKeys.length > 0) {
        await redis.del(...allKeys);
        logger.info({ count: allKeys.length }, 'All randevu cache cleared');
      }
    } catch (error) {
      logger.error({ error }, 'Failed to clear all cache');
    }
  }
}
