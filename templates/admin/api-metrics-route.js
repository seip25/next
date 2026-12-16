import { apiHandler } from "@seip/nextjs/action";
import { Metrics } from "@seip/nextjs/metrics";
import { ADMIN_COOKIE_KEY, ADMIN_ROLES, ADMIN_SCOPE } from "../../../admin/admin.config";

export const GET = apiHandler(
  {
    auth: true,
    roles: ADMIN_ROLES,
    cookieKey: ADMIN_COOKIE_KEY,
    scope: ADMIN_SCOPE,
  },
  async () => Metrics.collect({ includeDb: true })
);
