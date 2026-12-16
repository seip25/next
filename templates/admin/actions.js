"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Auth } from "@seip/nextjs/auth";
import { Hash } from "@seip/nextjs/hash";
import { Otp } from "@seip/nextjs/otp";
import { safeAction } from "@seip/nextjs/action";
import Admin from "{{MODELS_IMPORT}}/admin";
import { ADMIN_COOKIE_KEY, ADMIN_ROLES, ADMIN_SCOPE } from "./admin.config";

export const adminLoginAction = safeAction(
  {
    schema: {
      email: { required: true, email: true, trim: true },
      password: { required: true, min: 1 },
    },
    rateLimit: { max: 8, windowMs: 60_000, prefix: "seip-admin-login" },
  },
  async ({ data, raw }) => {
    const email = data.email.toLowerCase();
    const admin = await Admin.find({ email }, { withHidden: true });

    if (!admin || !(await Hash.verify(data.password, admin.password))) {
      return {
        success: false,
        error: true,
        status: 401,
        message: "Credenciales inválidas.",
        values: { email },
      };
    }

    if (!Auth.hasRole(admin, ADMIN_ROLES)) {
      return {
        success: false,
        error: true,
        status: 403,
        message: "Tu cuenta no tiene permisos para acceder al panel.",
        values: { email },
      };
    }

    const nextPath = Auth.safeRedirect(raw?.next, "/admin");
    const otpActive = Boolean(admin.otp_enabled) && Boolean(admin.otp_secret);

    if (otpActive) {
      const challengeToken = Auth.createTwoFactorChallenge(
        {
          id: admin.id,
          email: admin.email,
          role: admin.role,
          scope: ADMIN_SCOPE,
          next: nextPath,
        },
        { expiresIn: "5m" }
      );
      return {
        success: true,
        requiresOtp: true,
        challengeToken,
        email: admin.email,
      };
    }

    await Admin.update(admin.id, { last_login_at: new Date() });
    const cookieStore = await cookies();
    await Auth.login(
      { id: admin.id, email: admin.email, role: admin.role },
      { cookieKey: ADMIN_COOKIE_KEY, scope: ADMIN_SCOPE, cookieStore }
    );

    redirect(nextPath);
  }
);

export const adminVerifyOtpAction = safeAction(
  {
    schema: {
      challengeToken: { required: true },
      code: { required: true, trim: true },
    },
    rateLimit: { max: 10, windowMs: 60_000, prefix: "seip-admin-otp" },
  },
  async ({ data }) => {
    const pending = Auth.verifyTwoFactorChallenge(data.challengeToken);
    if (!pending || !pending.id || pending.scope !== ADMIN_SCOPE) {
      return {
        success: false,
        error: true,
        status: 401,
        code: "CHALLENGE_EXPIRED",
        message: "La verificación expiró. Vuelve a ingresar tu contraseña.",
      };
    }

    const admin = await Admin.find({ id: pending.id }, { withHidden: true });
    if (!admin || !admin.otp_secret) {
      return {
        success: false,
        error: true,
        status: 401,
        message: "Cuenta de administrador no disponible.",
      };
    }

    const totpCheck = Otp.verify(data.code, admin.otp_secret, {
      window: 1,
      lastUsedStep: admin.otp_last_step ?? null,
    });

    if (totpCheck.valid) {
      await Admin.update(admin.id, {
        otp_last_step: totpCheck.step,
        last_login_at: new Date(),
      });
    } else if (totpCheck.replayed) {
      return {
        success: false,
        error: true,
        status: 401,
        message: "Ese código TOTP ya fue usado. Espera el siguiente código de 6 dígitos.",
      };
    } else {
      const recoveryCheck = Otp.verifyRecoveryCode(data.code, admin.otp_recovery_codes);
      if (!recoveryCheck.valid) {
        return {
          success: false,
          error: true,
          status: 401,
          message: "Código 2FA o código de recuperación inválido.",
        };
      }
      await Admin.update(admin.id, {
        otp_recovery_codes: JSON.stringify(recoveryCheck.remaining),
        last_login_at: new Date(),
      });
    }

    Auth.revoke(data.challengeToken);

    const cookieStore = await cookies();
    await Auth.login(
      { id: admin.id, email: admin.email, role: admin.role },
      { cookieKey: ADMIN_COOKIE_KEY, scope: ADMIN_SCOPE, cookieStore }
    );

    redirect(Auth.safeRedirect(pending.next, "/admin"));
  }
);

export async function adminLogoutAction() {
  const cookieStore = await cookies();
  await Auth.logout({ cookieKey: ADMIN_COOKIE_KEY, cookieStore });
  redirect("/admin/login");
}
