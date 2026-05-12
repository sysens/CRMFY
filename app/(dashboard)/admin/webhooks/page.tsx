'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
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

type JsonPrimitive = string | number | boolean | null;
type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

interface WebhookLog {
  id: string;
  provider: string;
  externalEventId: string;
  status: string;
  deduped: boolean;
  message: string | null;
  metadata: JsonValue;
  createdAt: string;
}

export default function WebhookLogsPage() {
  const [logs, setLogs] = useState<WebhookLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [provider, setProvider] = useState<string>('all');
  const [status, setStatus] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [selectedLog, setSelectedLog] = useState<WebhookLog | null>(null);
  const limit = 20;

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const params = new URLSearchParams({
        limit: limit.toString(),
        offset: ((page - 1) * limit).toString(),
      });
      if (provider !== 'all') params.append('provider', provider);
      if (status !== 'all') params.append('status', status);
      if (search.trim()) params.append('q', search.trim());

      const res = await fetch(`/api/admin/webhooks?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setLogs(data.logs);
        setTotal(data.total);
      } else {
        const body = await res.json().catch(() => ({ error: 'Webhook loglarni yuklashda xatolik' })) as { error?: string }
        const nextError = body.error || 'Webhook loglarni yuklashda xatolik'
        setErrorMessage(nextError);
        toast.error(nextError);
      }
    } catch {
      const nextError = 'Webhook loglarni yuklashda xatolik'
      setErrorMessage(nextError);
      toast.error(nextError);
    } finally {
      setLoading(false);
    }
  }, [limit, page, provider, search, status]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  useEffect(() => {
    setPage(1);
  }, [provider, search, status]);

  const getStatusBadge = (status: string) => {
    switch (status.toLowerCase()) {
      case 'success':
      case 'processed':
        return <Badge variant="outline" className="bg-green-500/10 text-green-500 border-green-500/20 flex gap-1 items-center"><CheckCircle2 size={12} /> Muvaffaqiyatli</Badge>;
      case 'error':
      case 'failed':
        return <Badge variant="destructive" className="flex gap-1 items-center"><AlertCircle size={12} /> Xatolik</Badge>;
      default:
        return <Badge variant="secondary">{status}</Badge>;
    }
  };

  const selectedLogMetadata = useMemo(() => {
    if (!selectedLog?.metadata) {
      return null;
    }

    return JSON.stringify(selectedLog.metadata, null, 2);
  }, [selectedLog]);

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Webhook Jurnallari</h1>
            <p className="text-neutral-500 dark:text-neutral-400">Tashqi provayderlardan kelayotgan webhooklarni kuzating.</p>
          </div>
          <Button variant="outline" size="sm" onClick={fetchLogs} disabled={loading}>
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
            <div className="min-w-[240px] flex-1">
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-neutral-500 dark:text-neutral-400" />
                <Input
                  placeholder="Event ID yoki xabar bo'yicha qidirish..."
                  className="pl-8"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </div>
            </div>
            <Select value={provider} onValueChange={setProvider}>
              <SelectTrigger className="w-[170px]">
                <SelectValue placeholder="Provayder" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Barcha provayderlar</SelectItem>
                <SelectItem value="telegram">Telegram</SelectItem>
                <SelectItem value="whatsapp">WhatsApp</SelectItem>
                <SelectItem value="instagram">Instagram</SelectItem>
                <SelectItem value="facebook">Facebook</SelectItem>
                <SelectItem value="tiktok">TikTok</SelectItem>
                <SelectItem value="form">Web forma</SelectItem>
              </SelectContent>
            </Select>
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger className="w-[170px]">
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
            <Badge variant="secondary">{total} ta</Badge>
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
                    <TableHead>Event ID</TableHead>
                    <TableHead>Holat</TableHead>
                    <TableHead>Xabar</TableHead>
                    <TableHead className="text-right">Amallar</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loading ? (
                    Array.from({ length: 8 }).map((_, index) => (
                      <TableRow key={`webhook-loading-${index}`}>
                        <TableCell><Skeleton className="h-5 w-28" /></TableCell>
                        <TableCell><Skeleton className="h-5 w-20" /></TableCell>
                        <TableCell><Skeleton className="h-5 w-40" /></TableCell>
                        <TableCell><Skeleton className="h-5 w-24" /></TableCell>
                        <TableCell><Skeleton className="h-5 w-48" /></TableCell>
                        <TableCell className="text-right"><Skeleton className="h-8 w-8 ml-auto" /></TableCell>
                      </TableRow>
                    ))
                  ) : logs.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} className="h-24 text-center text-neutral-500 dark:text-neutral-400">
                        Webhook jurnallari topilmadi.
                      </TableCell>
                    </TableRow>
                  ) : (
                  logs.map((log) => (
                    <TableRow key={log.id}>
                      <TableCell className="font-medium">
                        {format(new Date(log.createdAt), 'MMM d, HH:mm:ss')}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className="uppercase text-[10px] font-bold">
                          {log.provider}
                        </Badge>
                      </TableCell>
                      <TableCell className="font-mono text-[11px] max-w-[150px] truncate">
                        {log.externalEventId}
                      </TableCell>
                      <TableCell>
                        {getStatusBadge(log.status)}
                        {log.deduped && (
                          <Badge variant="outline" className="ml-1 border-orange-500/10 bg-orange-500/5 text-[10px] text-orange-500">DEDUPED</Badge>
                        )}
                      </TableCell>
                      <TableCell className="max-w-[250px] truncate text-xs text-neutral-500 dark:text-neutral-400">
                        {log.message || '-'}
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
                  ))
                )}
              </TableBody>
            </Table>
          </div>

            <div className="flex items-center justify-between space-x-2 py-4">
              <div className="text-sm text-neutral-500 dark:text-neutral-400">
                {total} ta jurnaldan {logs.length} tasi ko'rsatilmoqda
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
                  <div className="font-medium uppercase">{selectedLog.provider}</div>
                </div>
                <div>
                  <div className="text-neutral-500 dark:text-neutral-400">Holat</div>
                  <div>{getStatusBadge(selectedLog.status)}</div>
                </div>
                <div>
                  <div className="text-neutral-500 dark:text-neutral-400">Event ID</div>
                  <div className="font-mono text-xs break-all">{selectedLog.externalEventId}</div>
                </div>
                <div>
                  <div className="text-neutral-500 dark:text-neutral-400">Vaqt</div>
                  <div>{format(new Date(selectedLog.createdAt), 'yyyy-MM-dd HH:mm:ss')}</div>
                </div>
              </div>
              <div>
                <div className="text-neutral-500 dark:text-neutral-400">Xabar</div>
                <div className="mt-1 rounded-md border border-border/70 bg-neutral-200/20 dark:bg-neutral-800/20 px-3 py-2">
                  {selectedLog.message || '-'}
                </div>
              </div>
              <div>
                <div className="text-neutral-500 dark:text-neutral-400">Metadata</div>
                <pre className="mt-1 max-h-96 overflow-auto rounded-md border border-border/70 bg-neutral-200/20 dark:bg-neutral-800/20 p-3 text-xs">
                  {selectedLogMetadata || '{}'}
                </pre>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
