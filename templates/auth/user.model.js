import { Model } from "@seip/nextjs/model";

export class User extends Model {
  static table = "users";
  static primaryKey = "id";
  static timestamps = true;
  static softDelete = false;

  static schema = {
    id: { type: "int", primary: true, auto: true },
    name: { type: "string", length: 120, default: "" },
    email: { type: "string", length: 190, required: true, unique: true, email: true },
    password: { type: "string", length: 255, required: true, hash: true, hidden: true },
    role: { type: "string", length: 40, default: "user" },
    otp_secret: { type: "string", length: 128, nullable: true, hidden: true },
    otp_enabled: { type: "boolean", default: false },
    otp_recovery_codes: { type: "text", nullable: true, hidden: true },
    otp_last_step: { type: "int", nullable: true, hidden: true },
    reset_token_hash: { type: "string", length: 128, nullable: true, hidden: true },
    reset_expires_at: { type: "datetime", nullable: true, hidden: true },
    last_login_at: { type: "datetime", nullable: true },
  };
}

export default User;
