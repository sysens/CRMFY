/**
 * Randevu Repository
 * Database operations for randevu checks.
 * RandevuCheck modeli prisma/schema/07_randevu.prisma da; prisma generate qilingach @prisma/client dan import qilish mumkin.
 */

import { injectable } from 'tsyringe';
import { prisma } from '@/lib/server/db';
import type { PrismaClient } from '@prisma/client';

/** Prisma sxemasidagi RandevuCheck modeliga mos tip (prisma generate qilinmaguncha ishlatiladi) */
export interface RandevuCheck {
  id: string;
  workspaceId: string;
  userId: string;
  basvuruNo: string;
  pasaportBelgeNo: string;
  checkType: string;
  success: boolean;
  status: string | null;
  permitType: string | null;
  dates: string | null;
  pttBarcode: string | null;
  error: string | null;
  attempts: number;
  createdAt: Date;
  updatedAt: Date;
}

/** prisma.randevuCheck delegate tipi (07_randevu.prisma modeli mavjud bo'lganda generatsiya qilinadi) */
type RandevuCheckDelegate = {
  create: (args: { data: CreateRandevuCheckData }) => Promise<RandevuCheck>;
  findUnique: (args: { where: { id: string }; include?: { user: { select: { id: boolean; name: boolean; email: boolean } } } }) => Promise<(RandevuCheck & { user?: { id: string; name: string | null; email: string | null } }) | null>;
  findMany: (args: { where: Record<string, unknown>; orderBy: { createdAt: 'desc' }; take: number; include?: { user: { select: { id: boolean; name: boolean; email: boolean } } } }) => Promise<(RandevuCheck & { user?: { id: string; name: string | null; email: string | null } })[]>;
  findFirst: (args: { where: { basvuruNo: string; workspaceId: string }; orderBy: { createdAt: 'desc' } }) => Promise<RandevuCheck | null>;
  count: (args: { where: Record<string, unknown> }) => Promise<number>;
  aggregate: (args: { where: Record<string, unknown>; _avg: { attempts: true } }) => Promise<{ _avg: { attempts: number | null } }>;
  delete: (args: { where: { id: string } }) => Promise<RandevuCheck>;
  deleteMany: (args: { where: { createdAt: { lt: Date } } }) => Promise<{ count: number }>;
};

type PrismaClientWithRandevu = PrismaClient & { randevuCheck: RandevuCheckDelegate };

const db = prisma as PrismaClientWithRandevu;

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
    return await db.randevuCheck.create({
      data,
    });
  }

  /**
   * ID bo'yicha topish
   */
  async findById(id: string): Promise<(RandevuCheck & { user?: { id: string; name: string | null; email: string | null } }) | null> {
    return await db.randevuCheck.findUnique({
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
  async findMany(filters: RandevuCheckFilters, limit = 50): Promise<(RandevuCheck & { user?: { id: string; name: string | null; email: string | null } })[]> {
    const where: Record<string, unknown> = {};

    if (filters.workspaceId) where.workspaceId = filters.workspaceId;
    if (filters.userId) where.userId = filters.userId;
    if (filters.basvuruNo) where.basvuruNo = filters.basvuruNo;
    if (filters.success !== undefined) where.success = filters.success;

    if (filters.startDate || filters.endDate) {
      (where as Record<string, Record<string, Date>>).createdAt = {};
      if (filters.startDate) (where.createdAt as Record<string, Date>).gte = filters.startDate;
      if (filters.endDate) (where.createdAt as Record<string, Date>).lte = filters.endDate;
    }

    return await db.randevuCheck.findMany({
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
    return await db.randevuCheck.findFirst({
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
    const where: Record<string, unknown> = { workspaceId };

    if (startDate || endDate) {
      (where as Record<string, Record<string, Date>>).createdAt = {};
      if (startDate) (where.createdAt as Record<string, Date>).gte = startDate;
      if (endDate) (where.createdAt as Record<string, Date>).lte = endDate;
    }

    const [total, successful, failed, avgAttempts] = await Promise.all([
      db.randevuCheck.count({ where }),
      db.randevuCheck.count({ where: { ...where, success: true } }),
      db.randevuCheck.count({ where: { ...where, success: false } }),
      db.randevuCheck.aggregate({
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
    await db.randevuCheck.delete({
      where: { id },
    });
  }

  /**
   * Eski record'larni tozalash (30 kundan eski)
   */
  async cleanup(daysOld = 30): Promise<number> {
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - daysOld);

    const result = await db.randevuCheck.deleteMany({
      where: {
        createdAt: {
          lt: cutoffDate,
        },
      },
    });

    return result.count;
  }
}
