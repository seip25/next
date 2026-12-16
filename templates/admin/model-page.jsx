import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { Auth } from "@seip/nextjs/auth";
import { AdminKit } from "@seip/nextjs/admin";
import { Badge } from "{{UI_IMPORT}}";
import ModelTable from "../../model-table";
import { ADMIN_COOKIE_KEY, ADMIN_ROLES, adminRegistry } from "../../admin.config";

export const dynamic = "force-dynamic";

export default async function AdminModelPage({ params, searchParams }) {
  const cookieStore = await cookies();
  await Auth.requireRole(ADMIN_ROLES, cookieStore, {
    cookieKey: ADMIN_COOKIE_KEY,
    redirectTo: "/admin/login",
    redirectToForbidden: "/admin/login",
  });

  const { slug } = await params;
  const entry = Object.hasOwn(adminRegistry.bySlug, slug) ? adminRegistry.bySlug[slug] : null;
  if (!entry) notFound();

  const resolvedSearchParams = await searchParams;
  const result = await AdminKit.queryModel(entry, resolvedSearchParams);

  return (
    <div className="d-flex flex-column gap-4">
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2">
        <div>
          <h1 className="h4 mb-1 fw-semibold">{entry.label}</h1>
          <p className="mb-0 small text-body-secondary">
            Tabla <code className="font-monospace">{entry.table}</code> · {result.total} registro{result.total === 1 ? "" : "s"}
          </p>
        </div>
        <Badge tone="neutral">Solo lectura</Badge>
      </div>

      <ModelTable
        columns={entry.columns}
        data={result.data}
        total={result.total}
        query={result.query}
        primaryKey={entry.primaryKey}
      />
    </div>
  );
}
