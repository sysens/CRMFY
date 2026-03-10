'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { 
  History, 
  ChevronLeft, 
  ChevronRight,
  Clock,
  Info,
  RefreshCw
} from 'lucide-react';
import { format } from 'date-fns';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { toast } from 'sonner';

type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue }
type JsonObject = { [key: string]: JsonValue }

interface AuditLog {
  id: string;
  action: string;
  entityType: string | null;
  entityId: string | null;
  payload: JsonObject | null;
  ipAddress: string | null;
  createdAt: string;
  user: {
    name: string | null;
    email: string;
  } | null;
}

export default function AuditLogPage() {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [offset, setOffset] = useState(0);
  const [entityType, setEntityType] = useState('');
  const [action, setAction] = useState('');
  const limit = 20;
  const REDACTED_KEYS = new Set(['password', 'passwordHash', 'token', 'secret', 'accessToken', 'refreshToken', 'authorization'])

  const sanitizePayload = (value: JsonValue, depth: number = 0): JsonValue => {
    if (depth > 6) return '[depth-limited]'
    if (typeof value === 'string') {
      return value.length > 400 ? `${value.slice(0, 400)}...[truncated]` : value
    }
    if (Array.isArray(value)) {
      return value.slice(0, 30).map((entry) => sanitizePayload(entry, depth + 1))
    }
    if (value && typeof value === 'object') {
      const sanitized: { [key: string]: JsonValue } = {}
      for (const [key, val] of Object.entries(value)) {
        sanitized[key] = REDACTED_KEYS.has(key) ? '[REDACTED]' : sanitizePayload(val as JsonValue, depth + 1)
      }
      return sanitized
    }
    return value
  }

    const fetchLogs = useCallback(async () => {
      setLoading(true);
      try {
        const params = new URLSearchParams();
        params.set('limit', limit.toString());
        params.set('offset', offset.toString());
        if (entityType) params.set('entityType', entityType);
        if (action) params.set('action', action);
        
        const res = await fetch(`/api/admin/audit?${params}`);
        const data = await res.json();
        
        if (res.ok) {
          setLogs(data.logs);
          setTotal(data.total);
        } else {
          toast.error(data.error || 'Loglarni yuklashda xatolik');
        }
      } catch {
        toast.error('Loglarni yuklashda xatolik');
      } finally {
        setLoading(false);
      }
    }, [action, entityType, limit, offset]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

    const getActionColor = (action: string) => {
      switch (action) {
        case 'CREATE': return 'bg-green-100 text-green-700';
        case 'UPDATE': return 'bg-blue-100 text-blue-700';
        case 'DELETE': return 'bg-red-100 text-red-700';
        case 'RESTORE': return 'bg-purple-100 text-purple-700';
        default: return 'bg-gray-100 text-gray-700';
      }
    };

    const getActionLabel = (action: string) => {
      switch (action) {
        case 'CREATE': return 'Yaratish';
        case 'UPDATE': return 'Tahrirlash';
        case 'DELETE': return "O'chirish";
        case 'RESTORE': return 'Tiklash';
        default: return action;
      }
    };

    const getEntityTypeLabel = (entityType: string | null) => {
      if (!entityType) return '-';
      switch (entityType) {
        case 'contact': return 'Kontakt';
        case 'deal': return 'Bitim';
        case 'task': return 'Vazifa';
        case 'pipeline': return 'Voronka';
        case 'stage': return 'Bosqich';
        case 'webform': return 'Veb-forma';
        case 'note': return 'Eslatma';
        case 'lead': return 'Lead';
        default: return entityType;
      }
    };

    const parseDetails = (payload: JsonObject | null): string => {
      if (!payload) return '-';
      try {
        return JSON.stringify(sanitizePayload(payload), null, 2);
      } catch {
        return '-';
      }
    };

  return (
    <div className="p-6 max-w-[1600px] mx-auto space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
            <h1 className="text-2xl font-bold flex items-center gap-2">
              <History className="text-primary" />
              Tizim amallari tarixi
            </h1>
          <p className="text-muted-foreground">Tizimda foydalanuvchilar tomonidan amalga oshirilgan barcha o'zgarishlar.</p>
        </div>

          <div className="flex items-center gap-2">
            <Select value={entityType || 'all'} onValueChange={(value) => { setEntityType(value === 'all' ? '' : value); setOffset(0); }}>
              <SelectTrigger className="w-[180px]">
                <SelectValue placeholder="Barcha turlar" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Barcha turlar</SelectItem>
                <SelectItem value="contact">Kontaktlar</SelectItem>
                <SelectItem value="deal">Bitimlar</SelectItem>
                <SelectItem value="task">Vazifalar</SelectItem>
                <SelectItem value="lead">Leadlar</SelectItem>
                <SelectItem value="pipeline">Voronkalar</SelectItem>
                <SelectItem value="stage">Bosqichlar</SelectItem>
                <SelectItem value="webform">Veb-formalar</SelectItem>
                <SelectItem value="note">Eslatmalar</SelectItem>
              </SelectContent>
            </Select>

            <Select value={action || 'all'} onValueChange={(value) => { setAction(value === 'all' ? '' : value); setOffset(0); }}>
              <SelectTrigger className="w-[170px]">
                <SelectValue placeholder="Barcha amallar" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Barcha amallar</SelectItem>
                <SelectItem value="CREATE">Yaratish</SelectItem>
                <SelectItem value="UPDATE">Tahrirlash</SelectItem>
                <SelectItem value="DELETE">O&apos;chirish</SelectItem>
                <SelectItem value="RESTORE">Tiklash</SelectItem>
              </SelectContent>
            </Select>

            <Button variant="outline" size="sm" onClick={fetchLogs} disabled={loading}>
              <RefreshCw className={`w-4 h-4 mr-1 ${loading ? 'animate-spin' : ''}`} />
              Yangilash
            </Button>
          </div>
      </div>

      <Card className="overflow-hidden border-border/70 shadow-none">
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base">Audit jurnali</CardTitle>
              <CardDescription>Foydalanuvchi amallari va tizim o&apos;zgarishlari tarixi.</CardDescription>
            </div>
            <Badge variant="secondary">{total} ta yozuv</Badge>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader className="bg-muted/50">
                <TableRow>
                  <TableHead>Vaqt</TableHead>
                  <TableHead>Foydalanuvchi</TableHead>
                  <TableHead>Amal</TableHead>
                  <TableHead>Ob&apos;ekt turi</TableHead>
                  <TableHead>ID</TableHead>
                  <TableHead>Tafsilotlar</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
              {loading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <TableRow key={i}>
                    <TableCell colSpan={6} className="px-4 py-3">
                      <Skeleton className="h-10 w-full" />
                    </TableCell>
                  </TableRow>
                ))
              ) : logs.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                    Hech qanday ma'lumot topilmadi.
                  </TableCell>
                </TableRow>
              ) : (
                logs.map((log) => (
                  <TableRow key={log.id} className="transition-colors hover:bg-muted/30">
                    <TableCell className="whitespace-nowrap text-muted-foreground">
                      <div className="flex items-center gap-2">
                        <Clock size={14} />
                        {format(new Date(log.createdAt), 'dd.MM.yyyy HH:mm')}
                      </div>
                    </TableCell>
                    <TableCell>
                        <div className="flex items-center gap-2">
                          <div className="w-6 h-6 rounded-full bg-primary/10 flex items-center justify-center text-[10px] font-bold text-primary">
                            {log.user?.name?.[0] || log.user?.email?.[0]?.toUpperCase() || '?'}
                          </div>
                          <div>
                              <div className="font-medium">{log.user?.name || "Noma'lum"}</div>
                            <div className="text-[10px] text-muted-foreground">{log.user?.email || '-'}</div>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <span className={`rounded-full px-2 py-1 text-[10px] font-bold uppercase ${getActionColor(log.action)}`}>
                          {getActionLabel(log.action)}
                        </span>
                      </TableCell>
                      <TableCell className="text-[11px] font-medium text-muted-foreground">
                        {getEntityTypeLabel(log.entityType)}
                      </TableCell>
                    <TableCell className="font-mono text-[11px] text-muted-foreground">
                      {log.entityId || '-'}
                    </TableCell>
                    <TableCell>
                          {log.payload ? (
                            <Popover>
                              <PopoverTrigger asChild>
                                <Button variant="ghost" size="sm" className="gap-1 px-0 text-primary hover:text-primary">
                                <Info size={14} /> Ko'rish
                                </Button>
                              </PopoverTrigger>
                              <PopoverContent align="end" className="w-96 p-3">
                                  <pre className="text-[10px] whitespace-pre-wrap font-mono max-h-40 overflow-y-auto">
                                    {parseDetails(log.payload)}
                                  </pre>
                              </PopoverContent>
                            </Popover>
                          ) : '-'}
                        </TableCell>
                  </TableRow>
                ))
              )}
              </TableBody>
            </Table>
          </div>
        </CardContent>

        <div className="flex items-center justify-between border-t bg-muted/20 p-4">
            <p className="text-xs text-muted-foreground">
              {total > 0 ? (
                <>Jami: <span className="font-medium text-foreground">{total}</span> tadan {offset + 1}-{Math.min(offset + limit, total)} ko'rsatilmoqda</>
              ) : (
                <>Hech qanday yozuv topilmadi</>
              )}
            </p>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={offset === 0 || loading}
              onClick={() => setOffset(Math.max(0, offset - limit))}
            >
              <ChevronLeft size={16} /> Oldingi
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={offset + limit >= total || loading}
              onClick={() => setOffset(offset + limit)}
            >
              Keyingi <ChevronRight size={16} />
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
