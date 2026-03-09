'use client';

import React, { useState, useEffect } from 'react';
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

interface TrashItem {
  id: string;
  type: string;
  displayName: string;
  deletedAt: string;
}

export default function TrashPage() {
  const [items, setItems] = useState<TrashItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState('all');
  const [confirmDialog, setConfirmDialog] = useState<{
    open: boolean;
    type: 'restore' | 'purge';
    item: TrashItem | null;
  }>({ open: false, type: 'restore', item: null });
  const [actionLoading, setActionLoading] = useState(false);

  const fetchTrash = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/trash');
      if (res.ok) {
        const data = await res.json();
        setItems(data.items);
      }
    } catch {
      toast.error("O'chirilgan elementlarni yuklashda xatolik");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTrash();
  }, []);

  const handleRestore = async (type: string, id: string) => {
    setActionLoading(true);
    try {
      await api.request('/api/admin/trash/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type, itemIds: [id] }),
      });
      toast.success('Element muvaffaqiyatli tiklandi');
      void fetchTrash();
    } catch {
      toast.error('Tiklashda xatolik');
    } finally {
      setActionLoading(false);
      setConfirmDialog({ open: false, type: 'restore', item: null });
    }
  };

  const handlePurge = async (type: string, id: string) => {
    setActionLoading(true);
    try {
      await api.request('/api/admin/trash/purge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type, itemIds: [id] }),
      });
      toast.success('Element butunlay o\'chirildi');
      void fetchTrash();
    } catch {
      toast.error('O\'chirishda xatolik');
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

  const filteredItems = items.filter(item => {
    const matchesSearch = item.displayName.toLowerCase().includes(search.toLowerCase());
    const matchesType = filterType === 'all' || item.type === filterType;
    return matchesSearch && matchesType;
  });

  const getTypeColor = (type: string) => {
    switch (type) {
      case 'contact': return 'bg-blue-100 text-blue-700';
      case 'deal': return 'bg-green-100 text-green-700';
      case 'lead': return 'bg-violet-100 text-violet-700';
      case 'task': return 'bg-amber-100 text-amber-700';
      case 'pipeline': return 'bg-purple-100 text-purple-700';
      case 'stage': return 'bg-indigo-100 text-indigo-700';
      case 'webform': return 'bg-cyan-100 text-cyan-700';
      case 'note': return 'bg-orange-100 text-orange-700';
      default: return 'bg-gray-100 text-gray-700';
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

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2">
              <Trash2 className="w-6 h-6 text-red-500" />
              Axlat qutisi
            </h1>
            <p className="text-muted-foreground">O'chirilgan elementlarni boshqaring va tiklang.</p>
          </div>
          <Button variant="outline" size="sm" onClick={fetchTrash} disabled={loading}>
            <RefreshCw className={`w-4 h-4 mr-2 ${loading ? 'animate-spin' : ''}`} />
            Yangilash
          </Button>
        </div>

      <Card className="border-border/70 shadow-none">
        <CardHeader className="pb-4">
          <CardTitle className="text-base">Filtrlar</CardTitle>
          <CardDescription>Qidiruv va tur bo&apos;yicha axlat qutisidagi elementlarni toraytiring.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col gap-4 sm:flex-row">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input 
                placeholder="O'chirilgan elementlarni qidirish..." 
                className="pl-10"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <Select value={filterType} onValueChange={setFilterType}>
              <SelectTrigger className="w-full sm:w-[220px]">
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
            <Badge variant="secondary">{filteredItems.length} ta</Badge>
          </div>
        </CardHeader>
        <CardContent className="p-0">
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
                ) : filteredItems.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="text-center py-10 text-muted-foreground">
                      Axlat qutisi bo&apos;sh
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredItems.map((item) => (
                    <TableRow key={`${item.type}-${item.id}`}>
                      <TableCell className="font-medium">{item.displayName}</TableCell>
                      <TableCell>
                        <Badge variant="secondary" className={getTypeColor(item.type)}>
                          {getTypeLabel(item.type)}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-muted-foreground">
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
        </CardContent>
      </Card>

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
                : `"${confirmDialog.item?.displayName}" elementini butunlay o'chirmoqchimisiz? Bu amalni qaytarib bo'lmaydi!`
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
