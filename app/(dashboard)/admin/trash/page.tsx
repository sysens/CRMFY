'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Trash2, RotateCcw, Search, AlertTriangle, RefreshCw } from 'lucide-react';
import { format } from 'date-fns';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton'
import { 
  Table, 
  TableBody, 
  TableCell, 
  TableHead, 
  TableHeader, 
  TableRow 
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { api } from '@/lib/client/api';
import { fetchWithNetworkError } from '@/lib/client/error-handling';
import { useDebounce } from '@/lib/client/hooks';
import { TRASH_RETENTION_DAYS } from '@/lib/constants';

interface TrashItem {
  id: string;
  type: string;
  displayName: string;
  deletedAt: string;
}

interface TrashResponse {
  items: TrashItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  /** "Barcha turlar" ro'yxati oxirgi 2000 ta element bilan cheklangan */
  truncated?: boolean;
}

const PAGE_SIZE = 20;
const TYPES_WITH_FILES = new Set(['contact', 'deal', 'lead']);
const ITEM_GONE_MESSAGE = "Element topilmadi yoki uning holati allaqachon o'zgargan";

export default function TrashPage() {
  const [items, setItems] = useState<TrashItem[]>([]);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [refreshCount, setRefreshCount] = useState(0);
  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState('all');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [truncated, setTruncated] = useState(false);
  const [confirmDialog, setConfirmDialog] = useState<{
    open: boolean;
    type: 'restore' | 'purge';
    item: TrashItem | null;
  }>({ open: false, type: 'restore', item: null });
  const [actionLoading, setActionLoading] = useState(false);

  const debouncedSearch = useDebounce(search, 300);
  const requestIdRef = useRef(0);

  const params = new URLSearchParams({
    page: String(page),
    limit: String(PAGE_SIZE),
  });

  if (debouncedSearch.trim()) {
    params.set('q', debouncedSearch.trim());
  }

  if (filterType !== 'all') {
    params.set('type', filterType);
  }

  const query = params.toString();

  // Ekrandagi javob joriy so'rovniki bo'lmaguncha — yuklanmoqda
  const requestKey = `${query}#${refreshCount}`;
  const [settledKey, setSettledKey] = useState<string | null>(null);
  const loading = settledKey !== requestKey;
  const loadError = loading ? null : fetchError;
  // A → B → A tez almashsa ham A'ning eski javobi "yuklangan" deb ko'rinmasin
  if (loading && settledKey !== null) setSettledKey(null);

  useEffect(() => {
    const fetchTrash = async () => {
      // Filtr tez almashtirilganda kech kelgan eski javob yangisini bosib ketmasin
      const requestId = ++requestIdRef.current;
      try {
        const res = await fetchWithNetworkError(`/api/admin/trash?${query}`, {
          credentials: 'include',
          cache: 'no-store',
        });
        const data = (await res.json().catch(() => ({}))) as Partial<TrashResponse> & { error?: string };
        if (requestId !== requestIdRef.current) return;

        if (!res.ok) {
          throw new Error(data.error || "O'chirilgan elementlarni yuklashda xatolik");
        }

        setItems(data.items ?? []);
        setTotal(data.total ?? 0);
        setTotalPages(data.totalPages ?? 1);
        setTruncated(data.truncated === true);
        setPage(data.page ?? 1);
        setFetchError(null);
      } catch (error) {
        if (requestId !== requestIdRef.current) return;
        const message =
          error instanceof Error
            ? error.message
            : "O'chirilgan elementlarni yuklashda xatolik";
        setItems([]);
        setTotal(0);
        setTotalPages(1);
        setFetchError(message);
      } finally {
        if (requestId === requestIdRef.current) setSettledKey(requestKey);
      }
    };

    void fetchTrash();
  }, [query, requestKey]);

  const refreshTrash = () => setRefreshCount((count) => count + 1);

  const handleRestore = async (type: string, id: string) => {
    setActionLoading(true);
    try {
      const result = await api.request<{ count?: number }>('/api/admin/trash/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type, itemIds: [id] }),
      });
      if (result.count === 0) {
        toast.warning(ITEM_GONE_MESSAGE);
      } else {
        toast.success('Element muvaffaqiyatli tiklandi');
      }
      refreshTrash();
    } catch (error) {
      toast.error(error instanceof Error && error.message ? error.message : 'Tiklashda xatolik');
    } finally {
      setActionLoading(false);
      setConfirmDialog({ open: false, type: 'restore', item: null });
    }
  };

  const handlePurge = async (type: string, id: string) => {
    setActionLoading(true);
    try {
      const result = await api.request<{ count?: number; skipped?: Array<{ id: string }> }>('/api/admin/trash/purge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type, itemIds: [id] }),
      });
      if ((result.skipped?.length ?? 0) > 0) {
        toast.warning('Ba\'zi elementlar hali ishlatilayotgani uchun o\'chirilmadi');
      } else if (result.count === 0) {
        toast.warning(ITEM_GONE_MESSAGE);
      } else {
        toast.success('Element butunlay o\'chirildi');
      }
      refreshTrash();
    } catch (error) {
      toast.error(error instanceof Error && error.message ? error.message : 'O\'chirishda xatolik');
    } finally {
      setActionLoading(false);
      setConfirmDialog({ open: false, type: 'purge', item: null });
    }
  };

  const openConfirmDialog = (type: 'restore' | 'purge', item: TrashItem) => {
    setConfirmDialog({ open: true, type, item });
  };

  const handleConfirmAction = () => {
    if (!confirmDialog.item) return;
    if (confirmDialog.type === 'restore') {
      handleRestore(confirmDialog.item.type, confirmDialog.item.id);
    } else {
      handlePurge(confirmDialog.item.type, confirmDialog.item.id);
    }
  };

  const getTypeColor = (type: string) => {
    switch (type) {
      case 'contact': return 'bg-orange-500/10 text-orange-700 dark:bg-orange-500/15 dark:text-orange-400';
      case 'deal': return 'bg-green-100 text-green-700 dark:bg-green-500/15 dark:text-green-400';
      case 'lead': return 'bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-400';
      case 'task': return 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-400';
      case 'pipeline': return 'bg-purple-100 text-purple-700 dark:bg-purple-500/15 dark:text-purple-400';
      case 'stage': return 'bg-indigo-100 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-400';
      case 'webform': return 'bg-orange-500/10 text-orange-700 dark:bg-orange-500/15 dark:text-orange-400';
      case 'note': return 'bg-orange-100 text-orange-700 dark:bg-orange-500/15 dark:text-orange-400';
      default: return 'bg-gray-100 text-gray-700 dark:bg-gray-500/15 dark:text-gray-300';
    }
  };

  const getTypeLabel = (type: string) => {
    switch (type) {
      case 'contact': return 'Kontakt';
      case 'deal': return 'Bitim';
      case 'lead': return 'Lid';
      case 'task': return 'Vazifa';
      case 'pipeline': return 'Voronka';
      case 'stage': return 'Bosqich';
      case 'webform': return 'Veb-forma';
      case 'note': return 'Eslatma';
      default: return type;
    }
  };

  const resultCountBadge = useMemo(() => {
    if (loading) {
      return 'Yuklanmoqda...';
    }

    return `${total} ta`;
  }, [loading, total]);

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2">
              <Trash2 className="w-6 h-6 text-red-500" />
              Savatcha
            </h1>
            <p className="text-neutral-500 dark:text-neutral-400">
              O'chirilgan elementlarni boshqaring va tiklang. O'chirilganidan {TRASH_RETENTION_DAYS} kun o'tgan elementlar, agar boshqa yozuvlarda ishlatilmayotgan bo'lsa, avtomatik ravishda, fayllari bilan birga butunlay o'chiriladi.
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={refreshTrash} disabled={loading}>
            <RefreshCw className={`w-4 h-4 mr-2 ${loading ? 'animate-spin' : ''}`} />
            Yangilash
          </Button>
        </div>

      <Card className="border-border/70 shadow-none">
        <CardHeader className="pb-4">
          <CardTitle className="text-base">Filtrlar</CardTitle>
          <CardDescription>Qidiruv va tur bo&apos;yicha savatchadagi elementlarni toraytiring.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col gap-4 sm:flex-row">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-500 dark:text-neutral-400" />
              <Input 
                placeholder="O'chirilgan elementlarni qidirish..." 
                className="pl-10"
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              />
            </div>
            <Select value={filterType} onValueChange={(value) => { setFilterType(value); setPage(1); }}>
              <SelectTrigger aria-label="Tur" className="w-full sm:w-[220px]">
                <SelectValue placeholder="Barcha turlar" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Barcha turlar</SelectItem>
                <SelectItem value="contact">Kontaktlar</SelectItem>
                <SelectItem value="deal">Bitimlar</SelectItem>
                <SelectItem value="lead">Lidlar</SelectItem>
                <SelectItem value="task">Vazifalar</SelectItem>
                <SelectItem value="pipeline">Voronkalar</SelectItem>
                <SelectItem value="stage">Bosqichlar</SelectItem>
                <SelectItem value="webform">Veb-formalar</SelectItem>
                <SelectItem value="note">Eslatmalar</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      <Card className="overflow-hidden border-border/70 shadow-none">
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between gap-3">
            <CardTitle className="text-base">O&apos;chirilgan elementlar</CardTitle>
            {loadError ? null : <Badge variant="secondary">{resultCountBadge}</Badge>}
          </div>
          {truncated && !loadError ? (
            <CardDescription>
              Bu yerda faqat oxirgi 2000 ta element ko&apos;rsatiladi. Eskiroqlarini ko&apos;rish uchun yuqoridan turni tanlang.
            </CardDescription>
          ) : null}
        </CardHeader>
        <CardContent className="p-0">
          {loadError ? (
            <div className="border-t border-border/70 px-4 py-10 text-center">
              <p className="text-sm text-destructive">{loadError}</p>
              <Button
                variant="outline"
                size="sm"
                className="mt-4"
                onClick={refreshTrash}
                disabled={loading}
              >
                Qayta urinish
              </Button>
            </div>
          ) : (
          <div className="overflow-hidden rounded-none border-t border-border/70">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Element</TableHead>
                  <TableHead>Tur</TableHead>
                  <TableHead>O'chirilgan sana</TableHead>
                  <TableHead className="text-right">Amal</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  Array.from({ length: 6 }).map((_, index) => (
                    <TableRow key={`trash-loading-${index}`}>
                      <TableCell><Skeleton className="h-5 w-40" /></TableCell>
                      <TableCell><Skeleton className="h-5 w-20" /></TableCell>
                      <TableCell><Skeleton className="h-5 w-36" /></TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-2">
                          <Skeleton className="h-8 w-20" />
                          <Skeleton className="h-8 w-20" />
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                ) : items.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="text-center py-10 text-neutral-500 dark:text-neutral-400">
                      Savatcha bo&apos;sh
                    </TableCell>
                  </TableRow>
                ) : (
                  items.map((item) => (
                    <TableRow key={`${item.type}-${item.id}`}>
                      <TableCell className="max-w-56 truncate font-medium sm:max-w-md" title={item.displayName}>{item.displayName}</TableCell>
                      <TableCell>
                        <Badge variant="secondary" className={getTypeColor(item.type)}>
                          {getTypeLabel(item.type)}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-neutral-500 dark:text-neutral-400">
                        {format(new Date(item.deletedAt), 'dd.MM.yyyy HH:mm')}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-2">
                          <Button 
                            variant="outline" 
                            size="sm" 
                            className="gap-1"
                            onClick={() => openConfirmDialog('restore', item)}
                          >
                            <RotateCcw className="w-4 h-4" />
                            Tiklash
                          </Button>
                          <Button 
                            variant="destructive" 
                            size="sm" 
                            className="gap-1"
                            onClick={() => openConfirmDialog('purge', item)}
                          >
                            <Trash2 className="w-4 h-4" />
                            O&apos;chirish
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
          )}
        </CardContent>
      </Card>

      {!loadError && totalPages > 1 ? (
        <div className="flex items-center justify-between rounded-lg border border-border/70 bg-neutral-50 dark:bg-neutral-900 px-4 py-3">
          <div className="text-sm text-neutral-500 dark:text-neutral-400">
            Sahifa {page} / {totalPages}
          </div>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1 || loading}
              onClick={() => setPage((current) => Math.max(1, current - 1))}
            >
              Oldingi
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
            >
              Keyingi
            </Button>
          </div>
        </div>
      ) : null}

      <Dialog open={confirmDialog.open} onOpenChange={(open) => setConfirmDialog({ ...confirmDialog, open })}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {confirmDialog.type === 'purge' && <AlertTriangle className="w-5 h-5 text-red-500" />}
              {confirmDialog.type === 'restore' ? 'Elementni tiklash' : 'Elementni butunlay o\'chirish'}
            </DialogTitle>
            <DialogDescription>
              {confirmDialog.type === 'restore' 
                ? `"${confirmDialog.item?.displayName}" elementini tiklamoqchimisiz? Element asl joyiga qaytariladi.`
                : `"${confirmDialog.item?.displayName}" elementini butunlay o'chirmoqchimisiz? ${TYPES_WITH_FILES.has(confirmDialog.item?.type ?? '') ? "Unga yuklangan fayllar ham o'chadi, qo'ng'iroq yozuvlari saqlanadi. " : ''}Bu amalni qaytarib bo'lmaydi!`
              }
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button 
              variant="outline" 
              onClick={() => setConfirmDialog({ open: false, type: 'restore', item: null })}
              disabled={actionLoading}
            >
              Bekor qilish
            </Button>
            <Button 
              variant={confirmDialog.type === 'purge' ? 'destructive' : 'default'}
              onClick={handleConfirmAction}
              disabled={actionLoading}
            >
              {actionLoading ? 'Bajarilmoqda...' : confirmDialog.type === 'restore' ? 'Tiklash' : 'O\'chirish'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
