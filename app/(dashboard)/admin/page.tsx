"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default function WorkspaceAdminPage() {
  return (
    <div className="p-6 space-y-6">
      <h1 className="text-2xl font-bold">Workspace Boshqaruvi</h1>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Workspace Sozlamalari</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">Workspace a'zolari va konfiguratsiyalarini boshqaring.</p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
