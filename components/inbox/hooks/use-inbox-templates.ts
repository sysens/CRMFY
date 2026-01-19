import { useState, useCallback, useEffect } from 'react';
import type { Template } from '@/lib/types/inbox';

export function useInboxTemplates() {
  const [templates, setTemplates] = useState<Template[]>([]);

  const fetchTemplates = useCallback(async () => {
    try {
      const res = await fetch('/api/inbox-templates');
      if (res.ok) {
        const data = await res.json();
        setTemplates(data.templates || []);
      }
    } catch (err) {
      console.warn('[useInboxTemplates] Shablonlarni yuklashda xatolik:', err);
    }
  }, []);

  useEffect(() => {
    fetchTemplates();
  }, [fetchTemplates]);

  const filterTemplates = useCallback((query: string): Template[] => {
    if (!query.startsWith('/')) return [];
    
    const searchQuery = query.slice(1).toLowerCase();
    return templates.filter(t => 
      t.name.toLowerCase().includes(searchQuery) || 
      t.body.toLowerCase().includes(searchQuery) ||
      (t.shortcut && t.shortcut.toLowerCase().includes(searchQuery))
    );
  }, [templates]);

  return {
    templates,
    fetchTemplates,
    filterTemplates,
  };
}
