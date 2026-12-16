import { Suspense } from "react";
import Link from "next/link";
import { cookies } from "next/headers";
import { Auth } from "@seip/nextjs/auth";
import { AdminKit } from "@seip/nextjs/admin";
import { Cache } from "@seip/nextjs/cache";
import { Metrics } from "@seip/nextjs/metrics";
import { Card, CardBody, CardFooter, buttonClasses } from "{{UI_IMPORT}}";
import MetricsDashboard from "./metrics-dashboard";
import { ADMIN_COOKIE_KEY, ADMIN_ROLES, ADMIN_SCOPE, adminRegistry } from "./admin.config";

// Request data (cookies/params) is read inside <Suspense>: compatible with and without
// `cacheComponents` (Next.js 16+), no `export const dynamic` needed.
export default function AdminDashboardPage() {
  return (
    <Suspense fallback={<div className="py-5 text-center small text-body-secondary">Cargando…</div>}>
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
    <div className="d-flex flex-column gap-4">
      <div>
        <h1 className="h4 mb-1 fw-semibold">Resumen del servidor</h1>
        <p className="mb-0 small text-body-secondary">
          Monitoreo de recursos en tiempo real, purga de caché y acceso de solo lectura a tus modelos.
        </p>
      </div>

      <MetricsDashboard
        initialMetrics={initialMetrics}
        initialCache={initialCache}
        streamEndpoint={streamEndpoint}
      />

      <section className="d-flex flex-column gap-3">
        <h2 className="h6 mb-0 fw-semibold">Modelos registrados</h2>
        <div className="row g-3">
          {adminRegistry.menu.map((item) => (
            <div key={item.slug} className="col-12 col-sm-6 col-lg-4">
              <Card interactive className="h-100 d-flex flex-column">
                <CardBody className="flex-grow-1 p-4">
                  <div className="text-primary mb-2" aria-hidden="true">
                    <svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor">
                      <path d="M3 5v14c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2H5c-1.11 0-2 .9-2 2zm16 14H5v-3h14v3zm0-5H5v-3h14v3zm0-5H5V6h14v3z" />
                    </svg>
                  </div>
                  <h3 className="h5 fw-normal mb-1 text-body-emphasis">{item.label}</h3>
                  <p className="mb-0 small text-body-secondary">
                    Tabla <code className="font-monospace">{item.table}</code> · Solo lectura, búsqueda y filtros.
                  </p>
                </CardBody>
                <CardFooter>
                  <Link href={`/admin/models/${item.slug}`} className={buttonClasses({ variant: "link", size: "sm" })}>
                    Abrir
                  </Link>
                </CardFooter>
              </Card>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
