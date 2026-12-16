import { Suspense } from "react";
import { cookies } from "next/headers";
import { Auth } from "@seip/nextjs/auth";
import { Logger } from "@seip/nextjs/logger";
import LogsViewer from "./logs-viewer";
import { ADMIN_COOKIE_KEY, ADMIN_ROLES, ADMIN_SCOPE } from "../admin.config";

// Request data (cookies/params) is read inside <Suspense>: compatible with and without
// `cacheComponents` (Next.js 16+), no `export const dynamic` needed.
export default function AdminLogsPage() {
  return (
    <Suspense fallback={<div className="d-flex flex-column gap-3 py-2"><div className="seip-skeleton" style={{ height: "8rem" }} /><div className="seip-skeleton" style={{ height: "14rem" }} /></div>}>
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
    <div className="d-flex flex-column gap-4">
      <div>
        <h1 className="h4 mb-1 fw-semibold">Logs del sistema</h1>
        <p className="mb-0 small text-body-secondary">
          Registro organizado por fecha (<code className="font-monospace">logs/YYYY-MM-DD/*.log</code>) con redacción automática de datos sensibles.
        </p>
      </div>

      <LogsViewer initialLogs={initialLogs} />
    </div>
  );
}
