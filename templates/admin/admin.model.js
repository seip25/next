import { Model } from "@seip/nextjs/model";

/**
 * Modelo de administradores del Panel Admin (@seip/nextjs).
 * Separado de los usuarios regulares de tu aplicación.
 */
export default class Admin extends Model {
  static table = "admins";
  static primaryKey = "id";
  static timestamps = true;
  static softDelete = false;

  static schema = {
    id: { type: "int", primary: true, auto: true },
    email: { type: "string", length: 190, required: true, unique: true, email: true },
    password: { type: "string", length: 255, required: true, hash: true, hidden: true },
    role: { type: "string", length: 40, default: "admin", enum: ["superadmin", "admin", "viewer"] },
    otp_secret: { type: "string", length: 128, nullable: true, hidden: true },
    otp_enabled: { type: "boolean", default: false },
    otp_recovery_codes: { type: "text", nullable: true, hidden: true },
    otp_last_step: { type: "int", nullable: true, hidden: true },
    last_login_at: { type: "datetime", nullable: true },
  };
}
