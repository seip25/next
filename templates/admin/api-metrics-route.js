import { apiHandler } from "@seip/nextjs/action";
import { Metrics } from "@seip/nextjs/metrics";
import { ADMIN_COOKIE_KEY, ADMIN_ROLES } from "../../../admin/admin.config";

export const dynamic = "force-dynamic";

export const GET = apiHandler(
  {
    auth: true,
    roles: ADMIN_ROLES,
    cookieKey: ADMIN_COOKIE_KEY,
  },
  async () => Metrics.collect({ includeDb: true })
);
