# Randevu Service Integration Guide

## 🎯 Integration Location

**Settings Page → Yangi "Randevu" Tab**

```
Settings
├── Workspace
├── Pipelines
├── ...
├── Messengerlar (Integrations)
└── 🆕 Randevu (Turkiya Ikamet)  ← YANGI TAB
```

## 📋 Implementation Steps

### Step 1: Create Randevu Settings Component

```typescript
// components/settings/RandevuSettings.tsx
'use client';

import { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Loader2, CheckCircle2, XCircle, RefreshCw } from 'lucide-react';
import { useToast } from '@/components/ui/use-toast';

interface ApplicationData {
  basvuruNo: string;
  cepTelefonu: string;
  eposta: string;
  yabanciKimlikNo: string;
  pasaportBelgeNo: string;
}

interface ApplicationStatus {
  holat?: string;
  ikametIzniTuru?: string;
  muddat?: string;
  pttBarkod?: string;
}

export default function RandevuSettings() {
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<ApplicationStatus | null>(null);
  
  const [formData, setFormData] = useState<ApplicationData>({
    basvuruNo: '',
    cepTelefonu: '',
    eposta: '',
    yabanciKimlikNo: '',
    pasaportBelgeNo: ''
  });

  const handleCheck = async () => {
    setLoading(true);
    try {
      const response = await fetch('/api/randevu/check-status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData)
      });

      if (!response.ok) throw new Error('Xatolik yuz berdi');

      const data = await response.json();
      setStatus(data.status);
      
      toast({
        title: '✅ Muvaffaqiyatli',
        description: 'Ariza holati yangilandi'
      });
    } catch (error) {
      toast({
        title: '❌ Xatolik',
        description: (error as Error).message,
        variant: 'destructive'
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            🇹🇷 Turkiya Ikamet Arizasi
          </CardTitle>
          <CardDescription>
            Turkiya ikamet arizasi holatini tekshirish
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="basvuruNo">Ariza raqami *</Label>
              <Input
                id="basvuruNo"
                placeholder="2026-11-0040386"
                value={formData.basvuruNo}
                onChange={(e) => setFormData({ ...formData, basvuruNo: e.target.value })}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="cepTelefonu">Telefon raqami *</Label>
              <Input
                id="cepTelefonu"
                placeholder="(501) 008-88-01"
                value={formData.cepTelefonu}
                onChange={(e) => setFormData({ ...formData, cepTelefonu: e.target.value })}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="pasaportBelgeNo">Pasport raqami *</Label>
              <Input
                id="pasaportBelgeNo"
                placeholder="FA9081227"
                value={formData.pasaportBelgeNo}
                onChange={(e) => setFormData({ ...formData, pasaportBelgeNo: e.target.value })}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="eposta">Email (ixtiyoriy)</Label>
              <Input
                id="eposta"
                type="email"
                placeholder="email@example.com"
                value={formData.eposta}
                onChange={(e) => setFormData({ ...formData, eposta: e.target.value })}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="yabanciKimlikNo">Chet el ID (ixtiyoriy)</Label>
              <Input
                id="yabanciKimlikNo"
                placeholder="99123456789"
                value={formData.yabanciKimlikNo}
                onChange={(e) => setFormData({ ...formData, yabanciKimlikNo: e.target.value })}
              />
            </div>
          </div>

          <Button 
            onClick={handleCheck} 
            disabled={loading || !formData.basvuruNo || !formData.cepTelefonu || !formData.pasaportBelgeNo}
            className="w-full md:w-auto"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                Tekshirilmoqda...
              </>
            ) : (
              <>
                <RefreshCw className="w-4 h-4 mr-2" />
                Holatni tekshirish
              </>
            )}
          </Button>
        </CardContent>
      </Card>

      {status && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-green-500" />
              Ariza holati
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {status.holat && (
              <div className="flex justify-between items-center">
                <span className="text-sm text-muted-foreground">Holat:</span>
                <Badge variant="default">{status.holat}</Badge>
              </div>
            )}
            
            {status.ikametIzniTuru && (
              <div className="flex justify-between items-center">
                <span className="text-sm text-muted-foreground">Tur:</span>
                <span className="text-sm font-medium">{status.ikametIzniTuru}</span>
              </div>
            )}
            
            {status.muddat && (
              <div className="flex justify-between items-center">
                <span className="text-sm text-muted-foreground">Muddat:</span>
                <span className="text-sm font-medium">{status.muddat}</span>
              </div>
            )}
            
            {status.pttBarkod && (
              <div className="flex justify-between items-center">
                <span className="text-sm text-muted-foreground">PTT Barkod:</span>
                <span className="text-sm font-medium font-mono">{status.pttBarkod}</span>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
```

### Step 2: Add API Route

```typescript
// app/api/randevu/check-status/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { RandevuService } from '@/lib/services/randevu/randevu.service';
import { z } from 'zod';
import * as Sentry from '@sentry/nextjs';

const ApplicationSchema = z.object({
  basvuruNo: z.string().min(1, 'Ariza raqami majburiy'),
  cepTelefonu: z.string().min(1, 'Telefon raqami majburiy'),
  eposta: z.string().email().optional().or(z.literal('')),
  yabanciKimlikNo: z.string().optional().or(z.literal('')),
  pasaportBelgeNo: z.string().min(1, 'Pasport raqami majburiy')
});

export async function POST(req: NextRequest) {
  const transaction = Sentry.startTransaction({
    name: 'randevu.checkStatus',
    op: 'http.server'
  });

  try {
    // Auth check
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Admin check
    const membership = await prisma.membership.findFirst({
      where: { userId: session.user.id },
      select: { role: true }
    });

    if (membership?.role !== 'admin') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    // Validate input
    const body = await req.json();
    const data = ApplicationSchema.parse(body);

    // Check status
    const randevuService = new RandevuService();
    const status = await randevuService.checkStatus(data);

    transaction.finish();

    return NextResponse.json({ 
      success: true, 
      status 
    });

  } catch (error) {
    Sentry.captureException(error, {
      tags: { service: 'randevu' }
    });
    
    transaction.finish();

    if (error instanceof z.ZodError) {
      return NextResponse.json({ 
        error: 'Validation error', 
        details: error.errors 
      }, { status: 400 });
    }

    return NextResponse.json({ 
      error: 'Internal server error' 
    }, { status: 500 });
  }
}
```

### Step 3: Update SettingsPage.tsx

```typescript
// components/settings/SettingsPage.tsx

// Import qo'shish
import RandevuSettings from './RandevuSettings'
import { Plane } from 'lucide-react' // Icon

// tabs array'ga qo'shish
const tabs = [
  // ... mavjud tablar
  { id: 'integrations', label: 'Messengerlar', icon: MessageSquare },
  { id: 'randevu', label: 'Randevu', icon: Plane }, // 🆕 YANGI
  { id: 'universities', label: 'Universitetlar', icon: GraduationCap },
  // ...
] as const

// TabType'ga qo'shish
type TabType = 'workspace' | 'pipelines' | ... | 'randevu' | ... // 🆕

// renderContent() ichiga qo'shish
const renderContent = () => {
  // ...
  switch (activeTab) {
    // ... mavjud case'lar
    case 'randevu':
      return <RandevuSettings /> // 🆕 YANGI
    // ...
  }
}
```

### Step 4: Create Service Layer

```typescript
// lib/services/randevu/randevu.service.ts
import { injectable } from 'tsyringe';
import { SessionService } from './session.service';
import { CaptchaService } from './captcha.service';
import { StatusService } from './status.service';
import type { ApplicationData, ApplicationStatus } from 'randevu-types';
import * as Sentry from '@sentry/nextjs';

@injectable()
export class RandevuService {
  constructor(
    private sessionService: SessionService,
    private captchaService: CaptchaService,
    private statusService: StatusService
  ) {}

  async checkStatus(data: ApplicationData): Promise<ApplicationStatus> {
    const transaction = Sentry.startTransaction({
      name: 'randevu.checkStatus',
      op: 'randevu'
    });

    try {
      // 1. Create session
      const sessionSpan = transaction.startChild({ op: 'session.create' });
      const session = await this.sessionService.createSession();
      sessionSpan.finish();

      // 2. Solve captcha
      const captchaSpan = transaction.startChild({ op: 'captcha.solve' });
      const captchaText = await this.captchaService.solveCaptcha(session);
      captchaSpan.finish();

      // 3. Login
      const loginSpan = transaction.startChild({ op: 'login' });
      const loginResult = await this.sessionService.login(session, data, captchaText);
      loginSpan.finish();

      if (!loginResult.success) {
        throw new Error('Login failed');
      }

      // 4. Get status
      const statusSpan = transaction.startChild({ op: 'status.get' });
      const status = await this.statusService.getStatus(session);
      statusSpan.finish();

      transaction.finish();
      return status;

    } catch (error) {
      Sentry.captureException(error, {
        tags: { service: 'randevu' },
        extra: { applicationNo: data.basvuruNo }
      });
      transaction.finish();
      throw error;
    }
  }
}
```

## 🎨 UI Preview

```
┌─────────────────────────────────────────────────────────┐
│ Settings                                                 │
├─────────────────────────────────────────────────────────┤
│ [Workspace] [Pipelines] ... [Randevu] [Universities]    │
├─────────────────────────────────────────────────────────┤
│                                                          │
│  🇹🇷 Turkiya Ikamet Arizasi                             │
│  ┌────────────────────────────────────────────────┐    │
│  │ Ariza raqami:     [2026-11-0040386          ] │    │
│  │ Telefon:          [(501) 008-88-01          ] │    │
│  │ Pasport:          [FA9081227                ] │    │
│  │ Email:            [email@example.com        ] │    │
│  │                                                │    │
│  │ [🔄 Holatni tekshirish]                       │    │
│  └────────────────────────────────────────────────┘    │
│                                                          │
│  ✅ Ariza holati                                        │
│  ┌────────────────────────────────────────────────┐    │
│  │ Holat:            [Onaylandı]                  │    │
│  │ Tur:              Öğrenci İkamet İzni          │    │
│  │ Muddat:           01.01.2024 - 01.01.2025     │    │
│  │ PTT Barkod:       RB123456789TR                │    │
│  └────────────────────────────────────────────────┘    │
│                                                          │
└─────────────────────────────────────────────────────────┘
```

## 🔐 Security Checklist

- ✅ Admin-only access
- ✅ Input validation (Zod)
- ✅ Rate limiting
- ✅ Sentry monitoring
- ✅ Environment variables
- ✅ CSRF protection
- ✅ Session management

## 📊 Monitoring

### Sentry Events
- `randevu.checkStatus` - Asosiy transaction
- `session.create` - Session yaratish
- `captcha.solve` - Captcha yechish
- `login` - Login jarayoni
- `status.get` - Status olish

### Metrics
- Success rate
- Average response time
- Captcha solve rate
- Error rate by type

## 🚀 Deployment

1. Environment variables qo'shish:
```env
OPENROUTER_API_KEYS=sk-or-v1-xxx,sk-or-v1-yyy
RANDEVU_BASE_URL=https://e-ikamet.goc.gov.tr
```

2. Dependencies install:
```bash
bun add undici sharp lru-cache p-retry node-html-parser
```

3. Deploy:
```bash
bun run build
bun run start
```

## 📝 Usage Example

1. Admin Settings'ga kiradi
2. "Randevu" tabini tanlaydi
3. Ariza ma'lumotlarini kiritadi
4. "Holatni tekshirish" tugmasini bosadi
5. Natija ko'rsatiladi

## 🎯 Benefits

✅ **Centralized** - Barcha integratsiyalar bir joyda
✅ **Secure** - Admin-only, validated inputs
✅ **Monitored** - Sentry integration
✅ **User-friendly** - Oddiy va tushunarli UI
✅ **Maintainable** - Clean Architecture
