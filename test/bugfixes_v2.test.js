import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Auth, RateLimit, safeAction, apiHandler } from "../index.js";
import { parseArgs } from "../core/util/args.js";

const SECRET = "bugfixes-v2-test-secret-key-32-chars!";

describe("Bugfixes v2: Auth proxy, RateLimit, CORS, safeAction/apiHandler, CLI args", () => {
  it("handleProxy sorts roleRoutes by specificity so nested routes take precedence", async () => {
    const viewerToken = Auth.generateToken({ id: 1, role: "viewer" }, SECRET, "10m");
    const superToken = Auth.generateToken({ id: 2, role: "superadmin" }, SECRET, "10m");

    const options = {
      roleRoutes: {
        "/admin": ["viewer", "superadmin"],
        "/admin/settings": ["superadmin"],
        "/api/admin": ["viewer", "superadmin"],
        "/api/admin/settings/*": ["superadmin"],
      },
      redirectToForbidden: "/403",
      secret: SECRET,
    };

    const viewerOnAdmin = await Auth.handleProxy(
      new Request("http://localhost/admin", { headers: { Authorization: `Bearer ${viewerToken}` } }),
      options
    );
    assert.equal(viewerOnAdmin, null);

    const viewerOnSettings = await Auth.handleProxy(
      new Request("http://localhost/admin/settings", { headers: { Authorization: `Bearer ${viewerToken}` } }),
      options
    );
    assert.equal(viewerOnSettings.status, 307);
    assert.equal(new URL(viewerOnSettings.headers.get("location")).pathname, "/403");

    const viewerOnApiSettings = await Auth.handleProxy(
      new Request("http://localhost/api/admin/settings/keys", { headers: { Authorization: `Bearer ${viewerToken}` } }),
      options
    );
    assert.equal(viewerOnApiSettings.status, 403);

    const superOnSettings = await Auth.handleProxy(
      new Request("http://localhost/admin/settings", { headers: { Authorization: `Bearer ${superToken}` } }),
      options
    );
    assert.equal(superOnSettings, null);
  });

  it("handleProxy avoids redirect loops for guestOnlyRoutes nested under roleRoutes", async () => {
    const options = {
      guestOnlyRoutes: ["/admin/login"],
      roleRoutes: { "/admin": ["admin"] },
      redirectToLogin: "/admin/login",
      redirectToDashboard: "/admin",
      redirectToForbidden: "/admin/login",
      secret: SECRET,
    };

    // Unauthenticated guest on /admin/login must pass through (no loop)
    const guestRes = await Auth.handleProxy(new Request("http://localhost/admin/login"), options);
    assert.equal(guestRes, null);

    // Non-admin logged-in user on /admin/login must not redirect to /admin -> /admin/login loop
    const userToken = Auth.generateToken({ id: 10, role: "user" }, SECRET, "10m");
    const nonAdminRes = await Auth.handleProxy(
      new Request("http://localhost/admin/login", { headers: { Authorization: `Bearer ${userToken}` } }),
      options
    );
    assert.equal(nonAdminRes, null);

    // Non-admin user when redirectToForbidden is /403 goes directly to /403
    const nonAdmin403 = await Auth.handleProxy(
      new Request("http://localhost/admin/login", { headers: { Authorization: `Bearer ${userToken}` } }),
      { ...options, redirectToForbidden: "/403" }
    );
    assert.equal(nonAdmin403.status, 307);
    assert.equal(new URL(nonAdmin403.headers.get("location")).pathname, "/403");

    // Admin user on /admin/login goes to /admin
    const adminToken = Auth.generateToken({ id: 11, role: "admin" }, SECRET, "10m");
    const adminRes = await Auth.handleProxy(
      new Request("http://localhost/admin/login", { headers: { Authorization: `Bearer ${adminToken}` } }),
      options
    );
    assert.equal(adminRes.status, 307);
    assert.equal(new URL(adminRes.headers.get("location")).pathname, "/admin");
  });

  it("RateLimit.check() includes allowed, resetAt, and retryAfter matching index.d.ts", () => {
    RateLimit.reset();
    const req = new Request("http://localhost/api", { headers: { "x-real-ip": "198.51.100.77" } });
    const first = RateLimit.check(req, { max: 1, windowMs: 10_000, prefix: "shape-test" });
    assert.equal(first.allowed, true);
    assert.equal(first.exceeded, false);
    assert.equal(first.resetAt, first.resetTime);
    assert.equal(first.retryAfter, 0);

    const second = RateLimit.check(req, { max: 1, windowMs: 10_000, prefix: "shape-test" });
    assert.equal(second.allowed, false);
    assert.equal(second.exceeded, true);
    assert.equal(second.resetAt, second.resetTime);
    assert.ok(second.retryAfter >= 1);
  });

  it("apiHandler CORS validates origin arrays, sets Vary: Origin, and never emits * with credentials", async () => {
    const handlerArr = apiHandler(
      { cors: { origin: ["https://a.example.com", "https://b.example.com"], credentials: true } },
      async () => ({ ok: true })
    );

    const allowedRes = await handlerArr(
      new Request("http://localhost/api/ping", { headers: { Origin: "https://b.example.com" } })
    );
    assert.equal(allowedRes.headers.get("access-control-allow-origin"), "https://b.example.com");
    assert.equal(allowedRes.headers.get("access-control-allow-credentials"), "true");
    assert.equal(allowedRes.headers.get("vary"), "Origin");

    const blockedRes = await handlerArr(
      new Request("http://localhost/api/ping", { headers: { Origin: "https://evil.example.com" } })
    );
    assert.equal(blockedRes.headers.get("access-control-allow-origin"), null);
    assert.equal(blockedRes.headers.get("access-control-allow-credentials"), null);
    assert.equal(blockedRes.headers.get("vary"), "Origin");

    const handlerWildcardCreds = apiHandler(
      { cors: { origin: "*", credentials: true } },
      async () => ({ ok: true })
    );
    const reflected = await handlerWildcardCreds(
      new Request("http://localhost/api/ping", { headers: { Origin: "https://client.local" } })
    );
    assert.equal(reflected.headers.get("access-control-allow-origin"), "https://client.local");
    assert.equal(reflected.headers.get("access-control-allow-credentials"), "true");
    assert.equal(reflected.headers.get("vary"), "Origin");
  });

  it("safeAction and apiHandler assign isolated default rate-limit prefixes per instance", async () => {
    RateLimit.reset();

    const actA = safeAction({ rateLimit: { max: 1, windowMs: 60_000, key: "same-user" } }, async () => "a");
    const actB = safeAction({ rateLimit: { max: 1, windowMs: 60_000, key: "same-user" } }, async () => "b");
    assert.equal((await actA({})).success, true);
    assert.equal((await actA({})).status, 429);
    // actB must still succeed on its first call
    assert.equal((await actB({})).success, true);

    const apiA = apiHandler({ rateLimit: { max: 1, windowMs: 60_000, key: "same-ip" } }, async () => ({ a: 1 }));
    const apiB = apiHandler({ rateLimit: { max: 1, windowMs: 60_000, key: "same-ip" } }, async () => ({ b: 1 }));
    assert.equal((await apiA(new Request("http://localhost/api/a"))).status, 200);
    assert.equal((await apiA(new Request("http://localhost/api/a"))).status, 429);
    assert.equal((await apiB(new Request("http://localhost/api/b"))).status, 200);
  });

  it("parseArgs handles --flag value, --flag=value, boolean flags, and positional args cleanly", () => {
    const parsed = parseArgs(
      ["admin", "--user", "admin@example.com", "--password=secretpass", "--no-2fa", "--role", "superadmin"],
      { booleanFlags: ["no-2fa", "force", "yes", "y"] }
    );
    assert.equal(parsed.command, "admin");
    assert.deepEqual(parsed.positional, []);
    assert.deepEqual(parsed.flags, {
      user: "admin@example.com",
      password: "secretpass",
      "no-2fa": true,
      role: "superadmin",
    });

    const parsedGo = parseArgs(["make:go", "sse", "notifications", "--dir=src/app", "--force"], {
      booleanFlags: ["force"],
    });
    assert.equal(parsedGo.command, "make:go");
    assert.deepEqual(parsedGo.positional, ["sse", "notifications"]);
    assert.deepEqual(parsedGo.flags, { dir: "src/app", force: true });

    const parsedModel = parseArgs(["--yes", "make:model", "Order", "--dir", "custom/models"], {
      booleanFlags: ["yes", "y"],
    });
    assert.equal(parsedModel.command, "make:model");
    assert.deepEqual(parsedModel.positional, ["Order"]);
    assert.equal(parsedModel.flags.yes, true);
    assert.equal(parsedModel.flags.dir, "custom/models");
  });
});
