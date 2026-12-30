/**
 * Randevu Cache Service
 * 
 * Redis caching for randevu checks
 */

import { injectable } from 'tsyringe';
import { redis } from '@/lib/server/redis';
import { logger } from '@/lib/server/logger';
import type { RandevuStatus } from './randevu.service';

@injectable()
export class RandevuCacheService {
  private readonly RESULT_PREFIX = 'randevu:result:';
  private readonly RESULT_TTL = 3600; // 1 hour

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
      logger.error({ err: error, basvuruNo }, 'Failed to cache result');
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
      // Redis adapteri JSON'ni o'zi o'qib, tayyor obyekt qaytaradi
      const cached = await redis.get<RandevuStatus>(key);

      if (!cached || typeof cached !== 'object') {
        return null;
      }

      logger.debug({ basvuruNo, checkType }, 'Result retrieved from cache');
      return cached;
    } catch (error) {
      logger.error({ err: error, basvuruNo }, 'Failed to get result from cache');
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
      logger.error({ err: error, basvuruNo }, 'Failed to delete result from cache');
    }
  }

  /**
   * Barcha cache'ni tozalash
   */
  async clearAll(): Promise<void> {
    try {
      const allKeys = await redis.keys(`${this.RESULT_PREFIX}*`);

      if (allKeys.length > 0) {
        await redis.del(...allKeys);
        logger.info({ count: allKeys.length }, 'All randevu cache cleared');
      }
    } catch (error) {
      logger.error({ err: error }, 'Failed to clear all cache');
    }
  }
}
