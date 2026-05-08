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
import { sanitizeSensitiveJson, type RedactableJsonValue } from '@/lib/shared/redaction';

type JsonObject = { [key: string]: JsonValue }
type JsonValue = RedactableJsonValue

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
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [offset, setOffset] = useState(0);
  const [entityType, setEntityType] = useState('');
  const [action, setAction] = useState('');
  const limit = 20;
    const fetchLogs = useCallback(async () => {
      setLoading(true);
      setErrorMessage(null);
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
          const nextError = data.error || 'Loglarni yuklashda xatolik';
          setErrorMessage(nextError);
          toast.error(nextError);
        }
      } catch {
        const nextError = 'Loglarni yuklashda xatolik';
        setErrorMessage(nextError);
        toast.error(nextError);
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
        case 'UPDATE': return 'bg-orange-500/10 text-orange-500';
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
      return JSON.stringify(
        sanitizeSensitiveJson(payload as RedactableJsonValue, {
          maxStringLength: 400,
          maxArrayLength: 30,
        }),
        null,
        2
      );
    } catch {
      return '-';
    }
    };

  return (
    <div className="p-6 max-w-[1600px] mx-auto space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
            <h1 className="text-2xl font-bold flex items-center gap-2">
              <History className="text-orange-500" />
              Tizim amallari tarixi
            </h1>
          <p className="text-neutral-500 dark:text-neutral-400">Tizimda foydalanuvchilar tomonidan amalga oshirilgan barcha o'zgarishlar.</p>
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
          {errorMessage ? (
            <div className="border-b border-destructive/20 bg-destructive/5 px-4 py-3 text-sm text-destructive">
              {errorMessage}
            </div>
          ) : null}
          <div className="overflow-x-auto">
            <Table>
              <TableHeader className="bg-neutral-200/50 dark:bg-neutral-800/50">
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
                  <TableCell colSpan={6} className="px-4 py-8 text-center text-neutral-500 dark:text-neutral-400">
                    Hech qanday ma'lumot topilmadi.
                  </TableCell>
                </TableRow>
              ) : (
                logs.map((log) => (
                  <TableRow key={log.id} className="transition-colors hover:bg-neutral-200/30 dark:hover:bg-neutral-800/30">
                    <TableCell className="whitespace-nowrap text-neutral-500 dark:text-neutral-400">
                      <div className="flex items-center gap-2">
                        <Clock size={14} />
                        {format(new Date(log.createdAt), 'dd.MM.yyyy HH:mm')}
                      </div>
                    </TableCell>
                    <TableCell>
                        <div className="flex items-center gap-2">
                          <div className="w-6 h-6 rounded-full bg-orange-500/10 flex items-center justify-center text-[10px] font-bold text-orange-500">
                            {log.user?.name?.[0] || log.user?.email?.[0]?.toUpperCase() || '?'}
                          </div>
                          <div>
                              <div className="font-medium">{log.user?.name || "Noma'lum"}</div>
                            <div className="text-[10px] text-neutral-500 dark:text-neutral-400">{log.user?.email || '-'}</div>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <span className={`rounded-full px-2 py-1 text-[10px] font-bold uppercase ${getActionColor(log.action)}`}>
                          {getActionLabel(log.action)}
                        </span>
                      </TableCell>
                      <TableCell className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                        {getEntityTypeLabel(log.entityType)}
                      </TableCell>
                    <TableCell className="font-mono text-[11px] text-neutral-500 dark:text-neutral-400">
                      {log.entityId || '-'}
                    </TableCell>
                    <TableCell>
                          {log.payload ? (
                            <Popover>
                              <PopoverTrigger asChild>
                                <Button variant="ghost" size="sm" className="gap-1 px-0 text-orange-500 hover:text-orange-500">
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

        <div className="flex items-center justify-between border-t bg-neutral-200/20 dark:bg-neutral-800/20 p-4">
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              {total > 0 ? (
                <>Jami: <span className="font-medium text-neutral-950 dark:text-neutral-50">{total}</span> tadan {offset + 1}-{Math.min(offset + limit, total)} ko'rsatilmoqda</>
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
