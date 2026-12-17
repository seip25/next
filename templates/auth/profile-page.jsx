import { Suspense } from "react";
import { cookies } from "next/headers";
import { Auth } from "@seip/nextjs/auth";
import { Skeleton } from "{{UI_IMPORT}}";
import User from "{{MODELS_IMPORT}}/user";
import ProfileClient from "./profile-client";

const AUTH_COOKIE_KEY = "auth";
const AUTH_SCOPE = "user";

// Request data (cookies/params) is read inside <Suspense>: compatible with and without
// `cacheComponents` (Next.js 16+), no `export const dynamic` needed.
export default function ProfilePage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-3xl space-y-4 py-2">
          <Skeleton className="h-40" />
          <Skeleton className="h-48" />
        </div>
      }
    >
      <ProfileContent />
    </Suspense>
  );
}

async function ProfileContent() {
  const cookieStore = await cookies();
  const sessionUser = await Auth.requireAuth(cookieStore, {
    cookieKey: AUTH_COOKIE_KEY,
    scope: AUTH_SCOPE,
    redirectTo: "/auth/login",
  });

  const dbUser = sessionUser?.id ? await User.find({ id: sessionUser.id }) : null;

  return (
    <ProfileClient
      initialUser={{
        id: dbUser?.id ?? sessionUser.id,
        name: dbUser?.name ?? sessionUser.name ?? "",
        email: dbUser?.email ?? sessionUser.email ?? "",
        role: dbUser?.role ?? sessionUser.role ?? "user",
        otpEnabled: Boolean(dbUser?.otp_enabled),
        externalProvider: sessionUser.provider && !dbUser ? sessionUser.provider : null,
      }}
    />
  );
}
