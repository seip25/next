import { apiHandler } from "@seip/nextjs/action";
import { Logger } from "@seip/nextjs/logger";
import { ADMIN_COOKIE_KEY, ADMIN_ROLES, ADMIN_SCOPE } from "../../../admin/admin.config";

export const GET = apiHandler(
  {
    auth: true,
    roles: ADMIN_ROLES,
    cookieKey: ADMIN_COOKIE_KEY,
    scope: ADMIN_SCOPE,
  },
  async ({ query }) => {
    const date = query?.date || undefined;
    const type = query?.type || undefined;
    const level = query?.level || undefined;
    const search = query?.search || undefined;
    const limit = query?.limit ? Number(query.limit) : 200;
    return Logger.listLogs({ date, type, level, search, limit });
  }
);

export const DELETE = apiHandler(
  {
    auth: true,
    roles: ADMIN_ROLES,
    cookieKey: ADMIN_COOKIE_KEY,
    scope: ADMIN_SCOPE,
  },
  async ({ data, query }) => {
    const date = data?.date || query?.date || undefined;
    const type = data?.type || query?.type || undefined;
    const result = await Logger.clearLogs({ date, type });
    const latest = await Logger.listLogs({ limit: 200 });
    return {
      ok: true,
      ...result,
      logs: latest,
    };
  }
);
