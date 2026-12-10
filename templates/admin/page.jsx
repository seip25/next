import Link from "next/link";
import { cookies } from "next/headers";
import { Auth } from "@seip/nextjs/auth";
import { AdminKit } from "@seip/nextjs/admin";
import { Cache } from "@seip/nextjs/cache";
import { Metrics } from "@seip/nextjs/metrics";
import { Card, CardBody, CardHeader } from "{{UI_IMPORT}}";
import MetricsDashboard from "./metrics-dashboard";
import { ADMIN_COOKIE_KEY, ADMIN_ROLES, adminRegistry } from "./admin.config";

export const dynamic = "force-dynamic";

export default async function AdminDashboardPage() {
  const cookieStore = await cookies();
  await Auth.requireRole(ADMIN_ROLES, cookieStore, {
    cookieKey: ADMIN_COOKIE_KEY,
    redirectTo: "/admin/login",
    redirectToForbidden: "/admin/login",
  });

  const [initialMetrics, streamEndpoint] = await Promise.all([
    Metrics.collect({ includeDb: true }),
    Promise.resolve(AdminKit.hasGoMetricsStream() ? "/api/admin/metrics/stream" : null),
  ]);
  const initialCache = Cache.stats();

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Resumen del servidor</h1>
        <p className="text-sm text-muted">
          Monitoreo de recursos en tiempo real y acceso de solo lectura a tus modelos.
        </p>
      </div>

      <MetricsDashboard
        initialMetrics={initialMetrics}
        initialCache={initialCache}
        streamEndpoint={streamEndpoint}
      />

      <section className="space-y-3">
        <h2 className="text-base font-semibold tracking-tight">Modelos registrados</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {adminRegistry.menu.map((item) => (
            <Link key={item.slug} href={`/admin/models/${item.slug}`} className="block">
              <Card interactive>
                <CardHeader title={item.label} description={`Tabla: ${item.table}`} />
                <CardBody className="pt-3 text-xs text-muted">
                  Ver registros, buscar y filtrar →
                </CardBody>
              </Card>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
