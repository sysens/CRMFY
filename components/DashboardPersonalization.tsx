'use client';

import React, { useState, useEffect } from 'react';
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
import { Settings, GripVertical, Eye, EyeOff, Save, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
} from "@/components/ui/dialog";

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
    <div ref={setNodeRef} style={style} className="flex items-center gap-3 p-3 bg-card border rounded-lg mb-2 group">
      <div {...attributes} {...listeners} className="cursor-grab hover:text-primary transition-colors">
        <GripVertical size={18} className="text-muted-foreground" />
      </div>
      <div className="flex-1 font-bold text-sm">{widget.label}</div>
      <Button 
        variant="ghost" 
        size="icon" 
        onClick={() => onToggle(widget.id)}
        className={widget.visible ? "text-primary" : "text-muted-foreground"}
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

  // config asinxron yuklanganida (fetchConfig) yoki o'zgarganda modal ichidagi ro'yxatni yangilash
  useEffect(() => {
    if (config.length > 0) {
      setItems(config);
    }
  }, [config]);

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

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

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="font-bold">
          <Settings className="w-4 h-4 mr-2" />
          Moslashtirish
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-md max-h-[80vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="font-black text-xl tracking-tight">Dashboardni moslashtirish</DialogTitle>
        </DialogHeader>
        
        <div className="flex-1 overflow-y-auto pr-2 py-4">
          <DndContext 
            sensors={sensors}
            collisionDetection={closestCenter}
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
