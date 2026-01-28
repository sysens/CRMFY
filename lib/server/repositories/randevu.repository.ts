/**
 * Randevu Repository
 * 
 * Database operations for randevu checks
 */

import { injectable } from 'tsyringe';
import { prisma } from '@/lib/server/db';
import type { RandevuCheck } from '@prisma/client';

export interface CreateRandevuCheckData {
  workspaceId: string;
  userId: string;
  basvuruNo: string;
  pasaportBelgeNo: string;
  checkType: 'email' | 'phone';
  success: boolean;
  status?: string;
  permitType?: string;
  dates?: string;
  pttBarcode?: string;
  error?: string;
  attempts: number;
}

export interface RandevuCheckFilters {
  workspaceId?: string;
  userId?: string;
  basvuruNo?: string;
  success?: boolean;
  startDate?: Date;
  endDate?: Date;
}

@injectable()
export class RandevuRepository {
  /**
   * Randevu check yaratish
   */
  async create(data: CreateRandevuCheckData): Promise<RandevuCheck> {
    return await prisma.randevuCheck.create({
      data,
    });
  }

  /**
   * ID bo'yicha topish
   */
  async findById(id: string): Promise<RandevuCheck | null> {
    return await prisma.randevuCheck.findUnique({
      where: { id },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
    });
  }

  /**
   * Filter bilan topish
   */
  async findMany(filters: RandevuCheckFilters, limit = 50): Promise<RandevuCheck[]> {
    const where: any = {};

    if (filters.workspaceId) where.workspaceId = filters.workspaceId;
    if (filters.userId) where.userId = filters.userId;
    if (filters.basvuruNo) where.basvuruNo = filters.basvuruNo;
    if (filters.success !== undefined) where.success = filters.success;

    if (filters.startDate || filters.endDate) {
      where.createdAt = {};
      if (filters.startDate) where.createdAt.gte = filters.startDate;
      if (filters.endDate) where.createdAt.lte = filters.endDate;
    }

    return await prisma.randevuCheck.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
    });
  }

  /**
   * Oxirgi check'ni topish
   */
  async findLatestByBasvuruNo(
    basvuruNo: string,
    workspaceId: string
  ): Promise<RandevuCheck | null> {
    return await prisma.randevuCheck.findFirst({
      where: {
        basvuruNo,
        workspaceId,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  /**
   * Statistika olish
   */
  async getStats(workspaceId: string, startDate?: Date, endDate?: Date) {
    const where: any = { workspaceId };

    if (startDate || endDate) {
      where.createdAt = {};
      if (startDate) where.createdAt.gte = startDate;
      if (endDate) where.createdAt.lte = endDate;
    }

    const [total, successful, failed, avgAttempts] = await Promise.all([
      prisma.randevuCheck.count({ where }),
      prisma.randevuCheck.count({ where: { ...where, success: true } }),
      prisma.randevuCheck.count({ where: { ...where, success: false } }),
      prisma.randevuCheck.aggregate({
        where,
        _avg: { attempts: true },
      }),
    ]);

    return {
      total,
      successful,
      failed,
      successRate: total > 0 ? (successful / total) * 100 : 0,
      avgAttempts: avgAttempts._avg.attempts || 0,
    };
  }

  /**
   * O'chirish
   */
  async delete(id: string): Promise<void> {
    await prisma.randevuCheck.delete({
      where: { id },
    });
  }

  /**
   * Eski record'larni tozalash (30 kundan eski)
   */
  async cleanup(daysOld = 30): Promise<number> {
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - daysOld);

    const result = await prisma.randevuCheck.deleteMany({
      where: {
        createdAt: {
          lt: cutoffDate,
        },
      },
    });

    return result.count;
  }
}
