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
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{entry.label}</h1>
          <p className="text-sm text-muted">
            Tabla <code className="font-mono text-xs">{entry.table}</code> · {result.total} registro{result.total === 1 ? "" : "s"}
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
