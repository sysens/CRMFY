'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { RefreshCcw, Search, AlertCircle, CheckCircle2, History } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton'
import { format } from 'date-fns';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useDebounce } from '@/lib/client/hooks';

type JsonPrimitive = string | number | boolean | null;
type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

interface WebhookLog {
  id: string;
  provider: string;
  externalEventId: string;
  status: string;
  deduped: boolean;
  message: string | null;
  metadata: JsonValue | null;
  createdAt: string;
}

interface SubmittedFieldEntry {
  key: string;
  label: string;
  value: string;
}

const PROVIDER_LABELS: Record<string, string> = {
  telegram: 'Telegram',
  whatsapp: 'WhatsApp',
  instagram: 'Instagram',
  facebook: 'Facebook',
  tiktok: 'TikTok',
  form: 'Web forma',
};

const FORM_METADATA_HIDDEN_KEYS = new Set([
  '_hp_',
  '_redirect',
  'turnstileToken',
]);

function isJsonRecord(value: JsonValue | null): value is { [key: string]: JsonValue } {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function formatMetadataKey(key: string): string {
  return key
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function formatMetadataValue(value: JsonValue): string {
  if (value === null) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);

  const serialized = JSON.stringify(value);
  if (!serialized || serialized === '{}' || serialized === '[]') return '';
  return serialized;
}

function getSubmittedFieldEntries(metadata: JsonValue | null): SubmittedFieldEntry[] {
  if (!isJsonRecord(metadata)) {
    return [];
  }

  return Object.entries(metadata).reduce<SubmittedFieldEntry[]>((entries, [key, value]) => {
    if (FORM_METADATA_HIDDEN_KEYS.has(key)) {
      return entries;
    }

    const displayValue = formatMetadataValue(value);
    if (!displayValue) {
      return entries;
    }

    entries.push({
      key,
      label: formatMetadataKey(key),
      value: displayValue,
    });
    return entries;
  }, []);
}

function getLogDisplayMessage(log: WebhookLog): string {
  if (log.provider === 'form') {
    const entries = getSubmittedFieldEntries(log.metadata);
    if (entries.length === 0) return "Yuborilgan ma'lumot topilmadi";

    return entries
      .slice(0, 4)
      .map((entry) => `${entry.label}: ${entry.value}`)
      .join(' | ');
  }

  return log.message || log.externalEventId || '-';
}

export default function WebhookLogsPage() {
  const [logs, setLogs] = useState<WebhookLog[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [provider, setProvider] = useState<string>('all');
  const [status, setStatus] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [selectedLog, setSelectedLog] = useState<WebhookLog | null>(null);
  const limit = 20;

  const debouncedSearch = useDebounce(search, 300);
  const requestIdRef = useRef(0);

  const params = new URLSearchParams({
    limit: limit.toString(),
    offset: ((page - 1) * limit).toString(),
  });
  if (provider !== 'all') params.append('provider', provider);
  if (status !== 'all') params.append('status', status);
  if (debouncedSearch.trim()) params.append('q', debouncedSearch.trim());
  const query = params.toString();

  // Ekrandagi javob joriy so'rovniki bo'lmaguncha — yuklanmoqda
  const [refreshCount, setRefreshCount] = useState(0);
  const requestKey = `${query}#${refreshCount}`;
  const [settledKey, setSettledKey] = useState<string | null>(null);
  const loading = settledKey !== requestKey;
  const errorMessage = loading ? null : loadError;
  // A → B → A tez almashsa ham A'ning eski javobi "yuklangan" deb ko'rinmasin
  if (loading && settledKey !== null) setSettledKey(null);

  useEffect(() => {
    const fetchLogs = async () => {
      // Filtr tez almashtirilganda kech kelgan eski javob yangisini bosib ketmasin
      const requestId = ++requestIdRef.current;
      try {
        const res = await fetch(`/api/admin/webhooks?${query}`);
        if (res.ok) {
          const data = await res.json();
          if (requestId !== requestIdRef.current) return;
          setLogs(data.logs);
          setTotal(data.total);
          setLoadError(null);
        } else {
          const body = await res.json().catch(() => ({ error: 'Webhook jurnalini yuklashda xatolik' })) as { error?: string }
          if (requestId !== requestIdRef.current) return;
          const nextError = body.error || 'Webhook jurnalini yuklashda xatolik'
          setLoadError(nextError);
          toast.error(nextError);
        }
      } catch {
        if (requestId !== requestIdRef.current) return;
        const nextError = 'Webhook jurnalini yuklashda xatolik'
        setLoadError(nextError);
        toast.error(nextError);
      } finally {
        if (requestId === requestIdRef.current) setSettledKey(requestKey);
      }
    };

    void fetchLogs();
  }, [query, requestKey]);

  const getStatusBadge = (status: string) => {
    switch (status.toLowerCase()) {
      case 'success':
      case 'processed':
        return <Badge variant="outline" className="bg-green-500/10 text-green-700 dark:text-green-400 border-green-500/20 flex gap-1 items-center"><CheckCircle2 size={12} /> Muvaffaqiyatli</Badge>;
      case 'error':
      case 'failed':
        return <Badge variant="destructive" className="flex gap-1 items-center"><AlertCircle size={12} /> Xatolik</Badge>;
      case 'received':
        return <Badge variant="secondary">Qabul qilindi</Badge>;
      case 'deduped':
        return <Badge variant="secondary">Takroriy</Badge>;
      default:
        return <Badge variant="secondary">{status}</Badge>;
    }
  };

  const selectedLogMetadata = useMemo(() => {
    if (selectedLog?.metadata === null || selectedLog?.metadata === undefined) {
      return null;
    }

    return JSON.stringify(selectedLog.metadata, null, 2);
  }, [selectedLog]);

  const selectedLogSubmittedFields = useMemo(
    () => (selectedLog ? getSubmittedFieldEntries(selectedLog.metadata) : []),
    [selectedLog]
  );

  // Ro'yxat yuklanmagan bo'lsa, "0 ta" yozuv yo'qligini bildirib qo'yardi
  const hasCount = logs.length > 0 || (!loading && !errorMessage);

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Webhook jurnali</h1>
            <p className="text-neutral-500 dark:text-neutral-400">Tashqi provayderlardan kelayotgan webhooklarni kuzating.</p>
          </div>
          <Button variant="outline" size="sm" onClick={() => setRefreshCount((count) => count + 1)} disabled={loading}>
            <RefreshCcw className={`w-4 h-4 mr-2 ${loading ? 'animate-spin' : ''}`} />
            Yangilash
          </Button>
        </div>

      <Card className="border-border/70 shadow-none">
        <CardHeader className="pb-4">
          <CardTitle className="text-base">Filtrlar</CardTitle>
          <CardDescription>Provayder va holat bo&apos;yicha webhook oqimini kuzating.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap gap-4">
            <div className="min-w-60 flex-1">
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-neutral-500 dark:text-neutral-400" />
                <Input
                  placeholder="Jurnal yozuvlari bo'yicha qidirish..."
                  className="pl-8"
                  value={search}
                  onChange={(event) => { setSearch(event.target.value); setPage(1); }}
                />
              </div>
            </div>
            <Select value={provider} onValueChange={(value) => { setProvider(value); setPage(1); }}>
              <SelectTrigger aria-label="Provayder" className="w-48">
                <SelectValue placeholder="Provayder" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Barcha provayderlar</SelectItem>
                {Object.entries(PROVIDER_LABELS).map(([value, label]) => (
                  <SelectItem key={value} value={value}>{label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={status} onValueChange={(value) => { setStatus(value); setPage(1); }}>
              <SelectTrigger aria-label="Holat" className="w-42.5">
                <SelectValue placeholder="Holat" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Barcha holatlar</SelectItem>
                <SelectItem value="processed">Muvaffaqiyatli</SelectItem>
                <SelectItem value="failed">Xatolik</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      <Card className="border-border/70 shadow-none">
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between gap-3">
            <CardTitle className="text-base">Webhook yozuvlari</CardTitle>
            {hasCount ? <Badge variant="secondary">{total} ta</Badge> : null}
          </div>
        </CardHeader>
        <CardContent>
          {errorMessage ? (
            <div className="mb-4 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
              {errorMessage}
            </div>
          ) : null}
          <div className="rounded-lg border border-border/70">
            <Table>
              <TableHeader>
                  <TableRow>
                    <TableHead>Vaqt</TableHead>
                    <TableHead>Provayder</TableHead>
                    <TableHead>Holat</TableHead>
                    <TableHead>Ma&apos;lumotlar</TableHead>
                    <TableHead className="text-right">Amallar</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loading ? (
                    Array.from({ length: 8 }).map((_, index) => (
                      <TableRow key={`webhook-loading-${index}`}>
                        <TableCell><Skeleton className="h-5 w-28" /></TableCell>
                        <TableCell><Skeleton className="h-5 w-20" /></TableCell>
                        <TableCell><Skeleton className="h-5 w-24" /></TableCell>
                        <TableCell><Skeleton className="h-5 w-48" /></TableCell>
                        <TableCell className="text-right"><Skeleton className="h-8 w-8 ml-auto" /></TableCell>
                      </TableRow>
                    ))
                  ) : logs.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="h-24 text-center text-neutral-500 dark:text-neutral-400">
                        {errorMessage ? 'Yozuvlar yuklanmadi.' : 'Webhook yozuvlari topilmadi.'}
                      </TableCell>
                    </TableRow>
                  ) : (
                  logs.map((log) => {
                    const displayMessage = getLogDisplayMessage(log);

                    return (
                      <TableRow key={log.id}>
                        <TableCell className="font-medium">
                          {format(new Date(log.createdAt), 'dd.MM.yyyy HH:mm:ss')}
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className="text-[10px] font-bold">
                            {PROVIDER_LABELS[log.provider] ?? log.provider}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          {getStatusBadge(log.status)}
                          {log.deduped && log.status !== 'deduped' && (
                            <Badge variant="outline" className="ml-1 border-orange-500/10 bg-orange-500/5 text-[10px] text-orange-700 dark:text-orange-400">Takroriy</Badge>
                          )}
                        </TableCell>
                        <TableCell className="max-w-[520px] truncate text-xs text-neutral-500 dark:text-neutral-400">
                          {displayMessage}
                        </TableCell>
                        <TableCell className="text-right">
                           <Button
                             variant="ghost"
                             size="icon"
                             className="h-8 w-8"
                             onClick={() => setSelectedLog(log)}
                             aria-label="Webhook tarixini ko'rish"
                           >
                             <History className="h-4 w-4" />
                           </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>

            <div className="flex items-center justify-between space-x-2 py-4">
              <div className="text-sm text-neutral-500 dark:text-neutral-400">
                {hasCount ? `${total} ta jurnaldan ${logs.length} tasi ko'rsatilmoqda` : null}
              </div>
              <div className="flex space-x-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPage(p => Math.max(1, p - 1))}
                  disabled={page === 1 || loading}
                >
                  Oldingi
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPage(p => p + 1)}
                  disabled={page * limit >= total || loading}
                >
                  Keyingi
                </Button>
              </div>
            </div>
        </CardContent>
      </Card>

      <Dialog open={selectedLog !== null} onOpenChange={(open) => !open && setSelectedLog(null)}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>Webhook tafsilotlari</DialogTitle>
          </DialogHeader>
          {selectedLog ? (
            <div className="space-y-4 text-sm">
              <div className="grid gap-3 md:grid-cols-2">
                <div>
                  <div className="text-neutral-500 dark:text-neutral-400">Provayder</div>
                  <div className="font-medium">{PROVIDER_LABELS[selectedLog.provider] ?? selectedLog.provider}</div>
                </div>
                <div>
                  <div className="text-neutral-500 dark:text-neutral-400">Holat</div>
                  <div>{getStatusBadge(selectedLog.status)}</div>
                </div>
                {selectedLog.provider !== 'form' ? (
                  <div>
                    <div className="text-neutral-500 dark:text-neutral-400">Hodisa ID</div>
                    <div className="font-mono text-xs break-all">{selectedLog.externalEventId}</div>
                  </div>
                ) : null}
                <div>
                  <div className="text-neutral-500 dark:text-neutral-400">Vaqt</div>
                  <div>{format(new Date(selectedLog.createdAt), 'dd.MM.yyyy HH:mm:ss')}</div>
                </div>
              </div>
              {selectedLog.provider === 'form' ? (
                <div>
                  <div className="text-neutral-500 dark:text-neutral-400">Yuborilgan ma&apos;lumotlar</div>
                  {selectedLogSubmittedFields.length > 0 ? (
                    <dl className="mt-1 grid gap-2 rounded-md border border-border/70 bg-neutral-200/20 p-3 dark:bg-neutral-800/20 md:grid-cols-2">
                      {selectedLogSubmittedFields.map((entry) => (
                        <div key={entry.key} className="min-w-0">
                          <dt className="text-xs text-neutral-500 dark:text-neutral-400">{entry.label}</dt>
                          <dd className="mt-0.5 break-words font-medium">{entry.value}</dd>
                        </div>
                      ))}
                    </dl>
                  ) : (
                    <div className="mt-1 rounded-md border border-border/70 bg-neutral-200/20 px-3 py-2 dark:bg-neutral-800/20">
                      Yuborilgan ma&apos;lumot topilmadi.
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <div>
                    <div className="text-neutral-500 dark:text-neutral-400">Xabar</div>
                    <div className="mt-1 rounded-md border border-border/70 bg-neutral-200/20 dark:bg-neutral-800/20 px-3 py-2">
                      {selectedLog.message || '-'}
                    </div>
                  </div>
                  <div>
                    <div className="text-neutral-500 dark:text-neutral-400">Qo&apos;shimcha ma&apos;lumot</div>
                    <pre className="mt-1 max-h-96 overflow-auto rounded-md border border-border/70 bg-neutral-200/20 dark:bg-neutral-800/20 p-3 text-xs">
                      {selectedLogMetadata || '{}'}
                    </pre>
                  </div>
                </>
              )}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
