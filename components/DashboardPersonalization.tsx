'use client';

import React, { useMemo, useState } from 'react';
import { 
  DndContext, 
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  useSortable
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Settings, GripVertical, Eye, EyeOff, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
} from "@/components/ui/dialog";
import { buildWidgetDragAccessibility } from './dashboard/widget-drag-accessibility';

export interface DashboardWidgetConfig {
  id: string;
  label: string;
  visible: boolean;
}

interface SortableItemProps {
  widget: DashboardWidgetConfig;
  onToggle: (id: string) => void;
}

function SortableItem({ widget, onToggle }: SortableItemProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging
  } = useSortable({ id: widget.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 1 : 0,
    opacity: isDragging ? 0.5 : 1,
  };

  return (
    <div ref={setNodeRef} style={style} className="flex items-center gap-3 p-3 bg-neutral-50 dark:bg-neutral-900 border rounded-lg mb-2 group">
      <div {...attributes} {...listeners} aria-label={`${widget.label}: o'rnini almashtirish`} className="cursor-grab touch-none hover:text-primary transition-colors">
        <GripVertical size={18} className="text-neutral-500 dark:text-neutral-400" />
      </div>
      <div className="flex-1 font-bold text-sm">{widget.label}</div>
      <Button 
        variant="ghost" 
        size="icon" 
        onClick={() => onToggle(widget.id)}
        aria-label={`${widget.label}: ${widget.visible ? 'yashirish' : "ko'rsatish"}`}
        className={widget.visible ? "text-primary" : "text-neutral-500 dark:text-neutral-400"}
      >
        {widget.visible ? <Eye size={18} /> : <EyeOff size={18} />}
      </Button>
    </div>
  );
}

interface Props {
  config: DashboardWidgetConfig[];
  onSave: (newConfig: DashboardWidgetConfig[]) => void;
}

export function DashboardPersonalization({ config, onSave }: Props) {
  const [items, setItems] = useState<DashboardWidgetConfig[]>(config);
  const [open, setOpen] = useState(false);

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );
  const dragAccessibility = useMemo(() => buildWidgetDragAccessibility(items), [items]);

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (active.id !== over?.id) {
      setItems((items) => {
        const oldIndex = items.findIndex((i) => i.id === active.id);
        const newIndex = items.findIndex((i) => i.id === over?.id);
        return arrayMove(items, oldIndex, newIndex);
      });
    }
  };

  const handleToggle = (id: string) => {
    setItems(items.map(item => 
      item.id === id ? { ...item, visible: !item.visible } : item
    ));
  };

  const handleSave = () => {
    onSave(items);
    setOpen(false);
  };

  const handleOpenChange = (nextOpen: boolean) => {
    setItems(config)
    setOpen(nextOpen)
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="h-9 rounded-xl border-border/70 bg-neutral-50 dark:bg-neutral-900/65 font-bold shadow-sm backdrop-blur-xl hover:bg-neutral-50/75 dark:hover:bg-neutral-800/80"
        >
          <Settings className="w-4 h-4 mr-2" />
          Moslashtirish
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-md max-h-[80vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="font-black text-xl tracking-tight">Ish stolini moslashtirish</DialogTitle>
        </DialogHeader>
        
        <div className="flex-1 overflow-y-auto pr-2 py-4">
          <DndContext 
            sensors={sensors}
            collisionDetection={closestCenter}
            accessibility={dragAccessibility}
            onDragEnd={handleDragEnd}
          >
            <SortableContext 
              items={items.map(i => i.id)}
              strategy={verticalListSortingStrategy}
            >
              {items.map((item) => (
                <SortableItem 
                  key={item.id} 
                  widget={item} 
                  onToggle={handleToggle} 
                />
              ))}
            </SortableContext>
          </DndContext>
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="ghost" onClick={() => setOpen(false)} className="font-bold">
            Bekor qilish
          </Button>
          <Button onClick={handleSave} className="font-bold">
            <Save className="w-4 h-4 mr-2" />
            Saqlash
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
