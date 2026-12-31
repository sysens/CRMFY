import type { View } from './Sidebar'

const ROUTE_VIEWS: Array<{ prefix: string; view: View }> = [
  { prefix: '/dashboard', view: 'desktop' },
  { prefix: '/deals', view: 'deals' },
  { prefix: '/leads', view: 'leads' },
  { prefix: '/inbox', view: 'inbox' },
  { prefix: '/tasks', view: 'tasks' },
  { prefix: '/contacts', view: 'contacts' },
  { prefix: '/applications', view: 'applications' },
  { prefix: '/presence', view: 'presence' },
  { prefix: '/university', view: 'universities' },
  { prefix: '/settings/universities', view: 'universities' },
  { prefix: '/settings', view: 'settings' },
  { prefix: '/admin/webhooks', view: 'webhooks' },
  { prefix: '/admin/trash', view: 'trash' },
  { prefix: '/admin/audit', view: 'audit' },
  { prefix: '/admin/students', view: 'students' },
  { prefix: '/admin', view: 'admin' },
  { prefix: '/administrator', view: 'administrator' },
  { prefix: '/analytics', view: 'analytics' },
]

const VIEW_TITLES: Record<View, string> = {
  desktop: 'Ish stoli',
  deals: 'Bitimlar',
  leads: 'Lidlar',
  inbox: 'Xabarlar',
  tasks: 'Vazifalar',
  contacts: 'Mijozlar',
  applications: 'Hujjatlar',
  students: 'Talabalar',
  presence: 'Ish vaqti tarixi',
  universities: 'Universitetlar',
  settings: 'Sozlamalar',
  admin: 'Admin panel',
  administrator: 'Tizim admini',
  webhooks: 'Webhook jurnali',
  trash: 'Savatcha',
  audit: 'Audit jurnali',
  analytics: 'Analitika',
}

export function getViewForPath(path: string): View {
  return ROUTE_VIEWS.find(({ prefix }) => path === prefix || path.startsWith(`${prefix}/`))?.view ?? 'desktop'
}

/** Sahifa sarlavhasi va brauzer yorlig'i uchun bitta nom */
export function getPageTitle(path: string): string {
  return VIEW_TITLES[getViewForPath(path)]
}
