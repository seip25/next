import { Suspense } from "react";
import Link from "next/link";
import { cookies } from "next/headers";
import { Auth } from "@seip/nextjs/auth";
import { AdminKit } from "@seip/nextjs/admin";
import { Cache } from "@seip/nextjs/cache";
import { Metrics } from "@seip/nextjs/metrics";
import { Card, CardBody, CardFooter, Skeleton, buttonClasses } from "{{UI_IMPORT}}";
import MetricsDashboard from "./metrics-dashboard";
import { ADMIN_COOKIE_KEY, ADMIN_ROLES, ADMIN_SCOPE, adminRegistry } from "./admin.config";

// Request data (cookies/params) is read inside <Suspense>: compatible with and without
// `cacheComponents` (Next.js 16+), no `export const dynamic` needed.
export default function AdminDashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4 py-2">
          <Skeleton className="h-24" />
          <Skeleton className="h-48" />
        </div>
      }
    >
      <AdminDashboardContent />
    </Suspense>
  );
}

async function AdminDashboardContent() {
  const cookieStore = await cookies();
  await Auth.requireRole(ADMIN_ROLES, cookieStore, {
    cookieKey: ADMIN_COOKIE_KEY,
    scope: ADMIN_SCOPE,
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
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-fg">Resumen del servidor</h1>
        <p className="text-sm text-muted">
          Monitoreo de recursos en tiempo real, purga de caché y acceso de solo lectura a tus modelos.
        </p>
      </div>

      <MetricsDashboard
        initialMetrics={initialMetrics}
        initialCache={initialCache}
        streamEndpoint={streamEndpoint}
      />

      <section className="space-y-3">
        <h2 className="text-base font-semibold text-fg">Modelos registrados</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {adminRegistry.menu.map((item) => (
            <Card key={item.slug} interactive className="flex flex-col">
              <CardBody className="flex-1 space-y-2">
                <div className="inline-flex size-9 items-center justify-center rounded-ui bg-primary/10 text-primary" aria-hidden="true">
                  <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 3v18" />
                    <rect width="18" height="18" x="3" y="3" rx="2" />
                    <path d="M3 9h18" />
                    <path d="M3 15h18" />
                  </svg>
                </div>
                <h3 className="text-base font-semibold text-fg">{item.label}</h3>
                <p className="text-sm text-muted">
                  Tabla <code className="font-mono text-xs">{item.table}</code> · Solo lectura, búsqueda y filtros.
                </p>
              </CardBody>
              <CardFooter>
                <Link href={`/admin/models/${item.slug}`} className={buttonClasses({ variant: "link", size: "sm" })}>
                  Abrir
                </Link>
              </CardFooter>
            </Card>
          ))}
        </div>
      </section>
    </div>
  );
}
