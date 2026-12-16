import { apiHandler } from "@seip/nextjs/action";
import { Cache } from "@seip/nextjs/cache";
import { Logger } from "@seip/nextjs/logger";
import { ADMIN_COOKIE_KEY, ADMIN_ROLES, ADMIN_SCOPE } from "../../../admin/admin.config";

export const GET = apiHandler(
  {
    auth: true,
    roles: ADMIN_ROLES,
    cookieKey: ADMIN_COOKIE_KEY,
    scope: ADMIN_SCOPE,
  },
  async () => Cache.stats()
);

export const POST = apiHandler(
  {
    auth: true,
    roles: ADMIN_ROLES,
    cookieKey: ADMIN_COOKIE_KEY,
    scope: ADMIN_SCOPE,
  },
  async ({ data, user }) => {
    const tags = data?.tags || (data?.tag ? [data.tag] : null);
    if (Array.isArray(tags) && tags.length > 0) {
      const revalidated = await Cache.revalidate(tags);
      await Logger.audit("admin.cache.revalidated", {
        by: user?.email || "admin",
        tags: revalidated,
      });
      return {
        ok: true,
        action: "revalidate",
        tags: revalidated,
        stats: Cache.stats(),
      };
    }

    const result = await Cache.clear();
    await Logger.audit("admin.cache.cleared", {
      by: user?.email || "admin",
      prefix: result.prefix,
      cleared: result.cleared,
    });
    return {
      ok: true,
      action: "clear",
      ...result,
      stats: Cache.stats(),
    };
  }
);

export const DELETE = POST;
