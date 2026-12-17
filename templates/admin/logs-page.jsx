import { Suspense } from "react";
import { cookies } from "next/headers";
import { Auth } from "@seip/nextjs/auth";
import { Logger } from "@seip/nextjs/logger";
import { Skeleton } from "{{UI_IMPORT}}";
import LogsViewer from "./logs-viewer";
import { ADMIN_COOKIE_KEY, ADMIN_ROLES, ADMIN_SCOPE } from "../admin.config";

// Request data (cookies/params) is read inside <Suspense>: compatible with and without
// `cacheComponents` (Next.js 16+), no `export const dynamic` needed.
export default function AdminLogsPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4 py-2">
          <Skeleton className="h-32" />
          <Skeleton className="h-56" />
        </div>
      }
    >
      <AdminLogsContent />
    </Suspense>
  );
}

async function AdminLogsContent() {
  const cookieStore = await cookies();
  await Auth.requireRole(ADMIN_ROLES, cookieStore, {
    cookieKey: ADMIN_COOKIE_KEY,
    scope: ADMIN_SCOPE,
    redirectTo: "/admin/login",
    redirectToForbidden: "/admin/login",
  });

  const initialLogs = await Logger.listLogs({ limit: 200 });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-fg">Logs del sistema</h1>
        <p className="text-sm text-muted">
          Registro organizado por fecha (<code className="font-mono text-xs">logs/YYYY-MM-DD/*.log</code>) con redacción automática de datos sensibles.
        </p>
      </div>

      <LogsViewer initialLogs={initialLogs} />
    </div>
  );
}
