import { cookies } from "next/headers";
import { Auth } from "@seip/nextjs/auth";
import { Logger } from "@seip/nextjs/logger";
import LogsViewer from "./logs-viewer";
import { ADMIN_COOKIE_KEY, ADMIN_ROLES } from "../admin.config";

export const dynamic = "force-dynamic";

export default async function AdminLogsPage() {
  const cookieStore = await cookies();
  await Auth.requireRole(ADMIN_ROLES, cookieStore, {
    cookieKey: ADMIN_COOKIE_KEY,
    redirectTo: "/admin/login",
    redirectToForbidden: "/admin/login",
  });

  const initialLogs = await Logger.listLogs({ limit: 200 });

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Logs del sistema</h1>
        <p className="text-sm text-muted">
          Registro organizado por fecha (<code className="font-mono">logs/YYYY-MM-DD/*.log</code>) con redacción automática de datos sensibles.
        </p>
      </div>

      <LogsViewer initialLogs={initialLogs} />
    </div>
  );
}
