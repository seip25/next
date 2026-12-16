import { cookies } from "next/headers";
import { Auth } from "@seip/nextjs/auth";
import User from "{{MODELS_IMPORT}}/user";
import ProfileClient from "./profile-client";

const AUTH_COOKIE_KEY = "auth";

export const dynamic = "force-dynamic";

export default async function ProfilePage() {
  const cookieStore = await cookies();
  const sessionUser = await Auth.requireAuth(cookieStore, {
    cookieKey: AUTH_COOKIE_KEY,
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
