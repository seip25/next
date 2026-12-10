import { Database, database, db, DB_TYPE } from "./core/database.js";
import { Config } from "./core/config.js";
import { Model, ModelQuery } from "./core/model.js";
import { Auth, AuthError, isNextInternalError } from "./core/auth.js";
import { Hash } from "./core/hash.js";
import { RateLimit } from "./core/ratelimit.js";
import { IA } from "./core/ia.js";
import { Validator, escapeXss } from "./core/validate.js";
import { Upload } from "./core/upload.js";
import { Seo } from "./core/seo.js";
import { WebSocketManager } from "./core/ws.js";
import { colors } from "./core/util/colors.js";
import { registerModule } from "./core/util/optional.js";
import { TableQuery } from "./core/table.js";
import { safeAction, apiHandler, HttpError } from "./core/action.js";
import { Cron } from "./core/cron.js";
import { Mailer } from "./core/mailer.js";
import { Otp } from "./core/otp.js";
import { Metrics } from "./core/metrics.js";
import { AdminKit } from "./core/admin.js";
import { Cache } from "./core/cache.js";
import { Logger } from "./core/logger.js";
import { Security } from "./core/security.js";
import { Webhooks, ApiKey } from "./core/webhooks.js";
import { Queue } from "./core/queue.js";
import { I18n } from "./core/i18n.js";
import { Sse } from "./core/sse.js";
import { Health } from "./core/health.js";
import { Backup } from "./core/backup.js";

export {
  Database,
  database,
  db,
  DB_TYPE,
  Config,
  Model,
  ModelQuery,
  Auth,
  AuthError,
  isNextInternalError,
  Hash,
  RateLimit,
  IA,
  Validator,
  escapeXss,
  Upload,
  Seo,
  WebSocketManager,
  colors,
  registerModule,
  TableQuery,
  safeAction,
  apiHandler,
  HttpError,
  Cron,
  Mailer,
  Otp,
  Metrics,
  AdminKit,
  Cache,
  Logger,
  Security,
  Webhooks,
  ApiKey,
  Queue,
  I18n,
  Sse,
  Health,
  Backup,
};

export default {
  Database,
  database,
  db,
  DB_TYPE,
  Config,
  Model,
  ModelQuery,
  Auth,
  AuthError,
  isNextInternalError,
  Hash,
  RateLimit,
  IA,
  Validator,
  escapeXss,
  Upload,
  Seo,
  WebSocketManager,
  colors,
  registerModule,
  TableQuery,
  safeAction,
  apiHandler,
  HttpError,
  Cron,
  Mailer,
  Otp,
  Metrics,
  AdminKit,
  Cache,
  Logger,
  Security,
  Webhooks,
  ApiKey,
  Queue,
  I18n,
  Sse,
  Health,
  Backup,
};
