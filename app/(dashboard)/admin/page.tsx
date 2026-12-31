import Link from "next/link";
import { Shield, Activity, Trash2, Webhook } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isDashboardWorkspaceAdmin, PermissionDeniedCard } from "../_lib/dashboard-permissions";

export default async function WorkspaceAdminPage() {
  if (!(await isDashboardWorkspaceAdmin())) {
    return <PermissionDeniedCard title="Workspace boshqaruvi" />;
  }

  const items = [
    {
      title: "Workspace sozlamalari",
      description: "A'zolar, rollar va ish maydoni konfiguratsiyasini boshqaring.",
      icon: Shield,
      status: "Asosiy",
      href: "/settings"
    },
    {
      title: "Audit jurnali",
      description: "Kim, qachon va nimani o'zgartirganini kuzating.",
      icon: Activity,
      status: "Kuzatuv",
      href: "/admin/audit"
    },
    {
      title: "Webhook jurnali",
      description: "Tashqi provayderlardan kelgan hodisalar holatini tekshiring.",
      icon: Webhook,
      status: "Integratsiya",
      href: "/admin/webhooks"
    },
    {
      title: "Savatcha",
      description: "O'chirilgan elementlarni tiklash yoki butunlay tozalash.",
      icon: Trash2,
      status: "Tiklash",
      href: "/admin/trash"
    },
  ];

  return (
    <div className="space-y-6 p-6">
      <div className="space-y-2">
        <h1 className="text-2xl font-bold tracking-tight">Workspace boshqaruvi</h1>
        <p className="max-w-2xl text-sm text-neutral-500 dark:text-neutral-400">
          Administrativ bo'limlar, audit nazorati va tiklash jarayonlari uchun markaziy boshqaruv nuqtasi.
        </p>
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <Link key={item.title} href={item.href} className="block">
              <Card className="h-full border-border/70 bg-neutral-50/85 dark:bg-neutral-900/65 shadow-none transition-colors hover:bg-neutral-200/40 dark:hover:bg-neutral-800/40">
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="rounded-lg border border-border/70 bg-neutral-200/30 dark:bg-neutral-800/30 p-2">
                      <Icon className="h-5 w-5 text-primary" />
                    </div>
                    <Badge variant="secondary">{item.status}</Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-2">
                  <CardTitle className="text-base">{item.title}</CardTitle>
                  <CardDescription>{item.description}</CardDescription>
                </CardContent>
              </Card>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
