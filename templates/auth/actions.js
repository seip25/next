"use server";

import { createHash, randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { Auth } from "@seip/nextjs/auth";
import { Hash } from "@seip/nextjs/hash";
import { Otp } from "@seip/nextjs/otp";
import { Mailer } from "@seip/nextjs/mailer";
import { Logger } from "@seip/nextjs/logger";
import { safeAction } from "@seip/nextjs/action";
import User from "{{MODELS_IMPORT}}/user";

const AUTH_COOKIE_KEY = "auth";
// Scope firmado en la sesión: /admin usa su propia cookie y scope ("admin"), así sus tokens no valen aquí.
const AUTH_SCOPE = "user";

function sha256Hex(raw) {
  return createHash("sha256").update(String(raw || ""), "utf8").digest("hex");
}

async function resolveBaseUrl() {
  const configured = process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL;
  if (configured) return configured.replace(/\/+$/, "");
  try {
    const hdrs = await headers();
    const host = hdrs.get("x-forwarded-host") || hdrs.get("host");
    const proto = hdrs.get("x-forwarded-proto") || "http";
    if (host) return `${proto}://${host}`;
  } catch {
    // ignore outside request context
  }
  return "http://localhost:3000";
}

export const registerAction = safeAction(
  {
    schema: {
      name: { required: true, min: 2, trim: true },
      email: { required: true, email: true, trim: true },
      password: { required: true, min: 8 },
    },
    rateLimit: { max: 8, windowMs: 60_000, prefix: "seip-user-register" },
  },
  async ({ data }) => {
    const email = data.email.toLowerCase();
    const existing = await User.find({ email });
    if (existing) {
      return {
        success: false,
        error: true,
        status: 409,
        errors: { email: ["Este correo ya está registrado."] },
        message: "Este correo electrónico ya se encuentra en uso.",
        values: { name: data.name, email },
      };
    }

    const userId = await User.create({
      name: data.name,
      email,
      password: data.password,
      role: "user",
      otp_enabled: false,
      last_login_at: new Date(),
    });

    await Logger.audit("auth.register", { userId, email });

    const cookieStore = await cookies();
    await Auth.login(
      { id: userId, name: data.name, email, role: "user" },
      { cookieKey: AUTH_COOKIE_KEY, scope: AUTH_SCOPE, cookieStore }
    );

    redirect("/dashboard");
  }
);

export const loginAction = safeAction(
  {
    schema: {
      email: { required: true, email: true, trim: true },
      password: { required: true, min: 1 },
    },
    rateLimit: { max: 10, windowMs: 60_000, prefix: "seip-user-login" },
  },
  async ({ data, raw }) => {
    const email = data.email.toLowerCase();
    const user = await User.find({ email }, { withHidden: true });

    if (!user || !(await Hash.verify(data.password, user.password))) {
      return {
        success: false,
        error: true,
        status: 401,
        message: "Correo o contraseña inválidos.",
        values: { email },
      };
    }

    const nextPath = Auth.safeRedirect(raw?.next, "/dashboard");
    const otpActive = Boolean(user.otp_enabled) && Boolean(user.otp_secret);

    if (otpActive) {
      const challengeToken = Auth.createTwoFactorChallenge(
        {
          id: user.id,
          name: user.name || "",
          email: user.email,
          role: user.role || "user",
          scope: AUTH_SCOPE,
          next: nextPath,
        },
        { expiresIn: "5m" }
      );
      return {
        success: true,
        requiresOtp: true,
        challengeToken,
        email: user.email,
      };
    }

    await User.update(user.id, { last_login_at: new Date() });
    await Logger.audit("auth.login", { userId: user.id, email: user.email });

    const cookieStore = await cookies();
    await Auth.login(
      { id: user.id, name: user.name || "", email: user.email, role: user.role || "user" },
      { cookieKey: AUTH_COOKIE_KEY, scope: AUTH_SCOPE, cookieStore }
    );

    redirect(nextPath);
  }
);

export const verifyLoginOtpAction = safeAction(
  {
    schema: {
      challengeToken: { required: true },
      code: { required: true, trim: true },
    },
    rateLimit: { max: 10, windowMs: 60_000, prefix: "seip-user-otp" },
  },
  async ({ data }) => {
    const pending = Auth.verifyTwoFactorChallenge(data.challengeToken);
    if (!pending || !pending.id || pending.scope !== AUTH_SCOPE) {
      return {
        success: false,
        error: true,
        status: 401,
        code: "CHALLENGE_EXPIRED",
        message: "La verificación expiró. Vuelve a iniciar sesión.",
      };
    }

    const user = await User.find({ id: pending.id }, { withHidden: true });
    if (!user || !user.otp_secret) {
      return {
        success: false,
        error: true,
        status: 401,
        message: "Cuenta no disponible.",
      };
    }

    const totpCheck = Otp.verify(data.code, user.otp_secret, {
      window: 1,
      lastUsedStep: user.otp_last_step ?? null,
    });

    if (totpCheck.valid) {
      await User.update(user.id, {
        otp_last_step: totpCheck.step,
        last_login_at: new Date(),
      });
    } else if (totpCheck.replayed) {
      return {
        success: false,
        error: true,
        status: 401,
        message: "Ese código ya fue utilizado. Espera el siguiente código de 6 dígitos.",
      };
    } else {
      const recoveryCheck = Otp.verifyRecoveryCode(data.code, user.otp_recovery_codes);
      if (!recoveryCheck.valid) {
        return {
          success: false,
          error: true,
          status: 401,
          message: "Código 2FA o código de recuperación inválido.",
        };
      }
      await User.update(user.id, {
        otp_recovery_codes: JSON.stringify(recoveryCheck.remaining),
        last_login_at: new Date(),
      });
    }

    Auth.revoke(data.challengeToken);
    await Logger.audit("auth.login.2fa", { userId: user.id, email: user.email });

    const cookieStore = await cookies();
    await Auth.login(
      { id: user.id, name: user.name || "", email: user.email, role: user.role || "user" },
      { cookieKey: AUTH_COOKIE_KEY, scope: AUTH_SCOPE, cookieStore }
    );

    redirect(Auth.safeRedirect(pending.next, "/dashboard"));
  }
);

export const forgotPasswordAction = safeAction(
  {
    schema: {
      email: { required: true, email: true, trim: true },
    },
    rateLimit: { max: 5, windowMs: 60_000, prefix: "seip-forgot-password" },
  },
  async ({ data }) => {
    const email = data.email.toLowerCase();
    const user = await User.find({ email });

    if (user) {
      const rawToken = randomBytes(32).toString("hex");
      const tokenHash = sha256Hex(rawToken);
      const expiresAt = new Date(Date.now() + 30 * 60 * 1000);

      await User.update(user.id, {
        reset_token_hash: tokenHash,
        reset_expires_at: expiresAt,
      });

      const baseUrl = await resolveBaseUrl();
      const resetUrl = `${baseUrl}/auth/reset-password?token=${encodeURIComponent(rawToken)}`;
      const appName = process.env.APP_NAME || "App";

      const mailer = new Mailer();
      await mailer.send({
        to: user.email,
        subject: `${appName} - Restablecer contraseña`,
        text: `Hola ${user.name || user.email},\n\nUsa este enlace para restablecer tu contraseña (expira en 30 minutos):\n${resetUrl}\n\nSi no solicitaste este cambio, ignora este mensaje.`,
        html: `<p>Hola <strong>${user.name || user.email}</strong>,</p><p>Haz clic en el siguiente enlace para restablecer tu contraseña (expira en 30 minutos):</p><p><a href="${resetUrl}">${resetUrl}</a></p><p>Si no solicitaste este cambio, ignora este mensaje.</p>`,
      });

      await Logger.audit("auth.password.forgot", { userId: user.id, email: user.email });
    }

    return {
      success: true,
      sent: true,
      message: "Si el correo existe en nuestro sistema, te enviamos un enlace para restablecer tu contraseña.",
    };
  }
);

export const resetPasswordAction = safeAction(
  {
    schema: {
      token: { required: true, trim: true },
      password: { required: true, min: 8 },
    },
    rateLimit: { max: 8, windowMs: 60_000, prefix: "seip-reset-password" },
  },
  async ({ data }) => {
    const tokenHash = sha256Hex(data.token);
    const user = await User.find({ reset_token_hash: tokenHash }, { withHidden: true });

    if (!user || !user.reset_expires_at) {
      return {
        success: false,
        error: true,
        status: 400,
        message: "El enlace de recuperación es inválido o ya fue usado.",
      };
    }

    const expMs = new Date(user.reset_expires_at).getTime();
    if (!Number.isFinite(expMs) || expMs <= Date.now()) {
      return {
        success: false,
        error: true,
        status: 400,
        message: "El enlace de recuperación expiró. Solicita uno nuevo.",
      };
    }

    await User.update(user.id, {
      password: data.password,
      reset_token_hash: null,
      reset_expires_at: null,
    });

    await Logger.audit("auth.password.reset", { userId: user.id, email: user.email });

    return {
      success: true,
      resetDone: true,
      message: "Contraseña restablecida correctamente. Ya puedes iniciar sesión.",
    };
  }
);

export const updateProfileAction = safeAction(
  {
    auth: true,
    cookieKey: AUTH_COOKIE_KEY,
    scope: AUTH_SCOPE,
    schema: {
      name: { required: true, min: 2, trim: true },
    },
  },
  async ({ data, user }) => {
    const dbUser = await User.find({ id: user.id });
    if (!dbUser) {
      return {
        success: false,
        error: true,
        status: 404,
        message: "Usuario no encontrado en la base de datos local.",
      };
    }

    await User.update(dbUser.id, { name: data.name });

    const cookieStore = await cookies();
    await Auth.login(
      { id: dbUser.id, name: data.name, email: dbUser.email, role: dbUser.role || "user" },
      { cookieKey: AUTH_COOKIE_KEY, scope: AUTH_SCOPE, cookieStore }
    );

    return {
      success: true,
      message: "Perfil actualizado correctamente.",
      name: data.name,
    };
  }
);

export const changePasswordAction = safeAction(
  {
    auth: true,
    cookieKey: AUTH_COOKIE_KEY,
    scope: AUTH_SCOPE,
    schema: {
      currentPassword: { required: true, min: 1 },
      newPassword: { required: true, min: 8 },
    },
  },
  async ({ data, user }) => {
    const dbUser = await User.find({ id: user.id }, { withHidden: true });
    if (!dbUser || !(await Hash.verify(data.currentPassword, dbUser.password))) {
      return {
        success: false,
        error: true,
        status: 400,
        message: "La contraseña actual es incorrecta.",
      };
    }

    await User.update(dbUser.id, { password: data.newPassword });
    await Logger.audit("auth.password.changed", { userId: dbUser.id });

    return {
      success: true,
      message: "Contraseña cambiada correctamente.",
    };
  }
);

export const beginTwoFactorSetupAction = safeAction(
  {
    auth: true,
    cookieKey: AUTH_COOKIE_KEY,
    scope: AUTH_SCOPE,
  },
  async ({ user }) => {
    const secret = Otp.generateSecret();
    const issuer = process.env.APP_NAME || "Seip App";
    const uri = Otp.keyUri({
      secret,
      account: user.email || String(user.id),
      issuer,
    });
    const qrSvg = Otp.toSvg(uri, { size: 180 });
    const setupToken = Auth.generateToken(
      { kind: "2fa-setup", id: user.id, secret },
      undefined,
      "15m"
    );

    return {
      success: true,
      secret,
      uri,
      qrSvg,
      setupToken,
    };
  }
);

export const confirmTwoFactorSetupAction = safeAction(
  {
    auth: true,
    cookieKey: AUTH_COOKIE_KEY,
    scope: AUTH_SCOPE,
    schema: {
      setupToken: { required: true },
      code: { required: true, trim: true },
    },
  },
  async ({ data, user }) => {
    const pending = Auth.verifyToken(data.setupToken);
    if (!pending || pending.kind !== "2fa-setup" || String(pending.id) !== String(user.id) || !pending.secret) {
      return {
        success: false,
        error: true,
        status: 400,
        message: "La configuración 2FA expiró. Genera un nuevo código QR.",
      };
    }

    const check = Otp.verify(data.code, pending.secret, { window: 1 });
    if (!check.valid) {
      return {
        success: false,
        error: true,
        status: 400,
        message: "Código inválido. Verifica el código de 6 dígitos en tu app.",
      };
    }

    const recovery = Otp.generateRecoveryCodes(8);
    await User.update(user.id, {
      otp_secret: pending.secret,
      otp_enabled: true,
      otp_recovery_codes: JSON.stringify(recovery.hashes),
      otp_last_step: check.step,
    });

    await Logger.audit("auth.2fa.enabled", { userId: user.id });

    return {
      success: true,
      enabled: true,
      recoveryCodes: recovery.codes,
      message: "Autenticación en dos pasos (2FA) activada.",
    };
  }
);

export const disableTwoFactorAction = safeAction(
  {
    auth: true,
    cookieKey: AUTH_COOKIE_KEY,
    scope: AUTH_SCOPE,
    schema: {
      password: { required: true, min: 1 },
    },
  },
  async ({ data, user }) => {
    const dbUser = await User.find({ id: user.id }, { withHidden: true });
    if (!dbUser || !(await Hash.verify(data.password, dbUser.password))) {
      return {
        success: false,
        error: true,
        status: 400,
        message: "Contraseña incorrecta. No se desactivó el 2FA.",
      };
    }

    await User.update(dbUser.id, {
      otp_enabled: false,
      otp_secret: null,
      otp_recovery_codes: null,
      otp_last_step: null,
    });

    await Logger.audit("auth.2fa.disabled", { userId: dbUser.id });

    return {
      success: true,
      enabled: false,
      message: "Autenticación en dos pasos desactivada.",
    };
  }
);

export async function logoutAction() {
  const cookieStore = await cookies();
  await Auth.logout({ cookieKey: AUTH_COOKIE_KEY, cookieStore });
  redirect("/auth/login");
}
