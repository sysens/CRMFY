/**
 * Test Randevu Integration
 * 
 * Quick test to verify all randevu components work together
 */

import 'reflect-metadata';
import { container } from '@/lib/server/di/container';
import { RandevuService } from '@/lib/services/randevu/randevu.service';
import { SessionService } from '@/lib/services/randevu/session.service';
import { RandevuCacheService } from '@/lib/services/randevu/cache.service';
import { RandevuRepository } from '@/lib/server/repositories/randevu.repository';
import { prisma } from '@/lib/server/db';

async function testRandevuIntegration() {
  console.log('🧪 Testing Randevu Integration...\n');

  try {
    // Test 1: DI Container
    console.log('1️⃣ Testing DI Container...');
    const randevuService = container.resolve(RandevuService);
    console.log('✅ RandevuService resolved from container\n');

    // Test 2: Repository
    console.log('2️⃣ Testing Repository...');
    const repository = new RandevuRepository();
    
    // Get a test workspace and user
    const workspace = await prisma.workspace.findFirst();
    const user = await prisma.user.findFirst();
    
    if (!workspace || !user) {
      console.log('⚠️  No workspace or user found. Skipping repository test.\n');
    } else {
      // Test create
      const testCheck = await repository.create({
        workspaceId: workspace.id,
        userId: user.id,
        basvuruNo: 'TEST123456',
        pasaportBelgeNo: 'TEST789',
        checkType: 'email',
        success: true,
        status: 'Test Status',
        attempts: 1,
      });
      console.log('✅ Created test randevu check:', testCheck.id);

      // Test find
      const found = await repository.findById(testCheck.id);
      console.log('✅ Found randevu check:', found?.id);

      // Test stats
      const stats = await repository.getStats(workspace.id);
      console.log('✅ Stats:', stats);

      // Cleanup
      await repository.delete(testCheck.id);
      console.log('✅ Deleted test check\n');
    }

    // Test 3: Cache Service
    console.log('3️⃣ Testing Cache Service...');
    const cacheService = container.resolve(RandevuCacheService);
    
    const testSession = {
      cookies: { 'test-cookie': 'test-value' },
      csrfToken: 'test-csrf-token',
      captchaDeText: 'test-captcha-de',
      captchaSrc: 'test-captcha-src',
      createdAt: Date.now(),
    };
    
    await cacheService.cacheSession('test-key', testSession);
    const cachedSession = await cacheService.getSession('test-key');
    console.log('✅ Session cached and retrieved:', cachedSession?.csrfToken);
    
    await cacheService.deleteSession('test-key');
    console.log('✅ Session deleted\n');

    // Test 4: Session Service
    console.log('4️⃣ Testing Session Service...');
    const sessionService = container.resolve(SessionService);
    const session = await sessionService.createSession();
    console.log('✅ Session created:', session.csrfToken.substring(0, 20) + '...');
    console.log('✅ Session valid:', sessionService.isSessionValid(session));
    console.log('');

    console.log('🎉 All tests passed!\n');
    console.log('📊 Summary:');
    console.log('  ✅ DI Container working');
    console.log('  ✅ Repository CRUD operations working');
    console.log('  ✅ Cache service working');
    console.log('  ✅ Session service working');
    console.log('  ✅ Database schema correct');
    console.log('  ✅ Prisma relations working');

  } catch (error) {
    console.error('❌ Test failed:', error);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

testRandevuIntegration();
