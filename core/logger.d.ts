export interface LogWriteOptions {
  type?: string;
  date?: string;
  logDir?: string;
  console?: boolean;
  throwOnError?: boolean;
}

export interface LogEntry {
  ts: string;
  date?: string;
  level: string;
  type: string;
  message: string;
  meta?: any;
  file?: string;
}

export interface LogFileInfo {
  date: string;
  type: string;
  filename: string;
  path: string;
  size: number;
  updatedAt: string;
}

export interface ListLogsOptions {
  date?: string;
  type?: string;
  level?: string;
  search?: string;
  limit?: number;
  logDir?: string;
}

export interface ListLogsResult {
  logDir: string;
  dates: string[];
  files: LogFileInfo[];
  entries: LogEntry[];
  total: number;
}

export interface ClearLogsOptions {
  date?: string;
  type?: string;
  logDir?: string;
}

export interface ClearLogsResult {
  logDir: string;
  deletedFiles: number;
  deletedDates: number;
}

export declare class Logger {
  static getLogDir(): string;
  static setLogDir(dir: string | null): string;
  static setConsoleEcho(enabled: boolean): void;
  static redact<T = any>(value: T): T;
  static redactUrl(urlInput: string): string;
  static write(
    type?: string,
    levelOrEntry?: string | { level?: string; message?: string; meta?: any; ts?: string | Date },
    message?: string | Error,
    meta?: any,
    options?: LogWriteOptions
  ): Promise<LogEntry>;
  static info(message: string, meta?: any, options?: LogWriteOptions): Promise<LogEntry>;
  static warn(message: string, meta?: any, options?: LogWriteOptions): Promise<LogEntry>;
  static error(messageOrErr: string | Error, meta?: any, options?: LogWriteOptions): Promise<LogEntry>;
  static audit(event: string, meta?: any, options?: LogWriteOptions): Promise<LogEntry>;
  static request(
    reqOrInfo:
      | string
      | {
          method?: string;
          url?: string;
          path?: string;
          pathname?: string;
          status?: number;
          statusCode?: number;
          durationMs?: number;
          ip?: string | null;
          userAgent?: string | null;
          headers?: Headers | Record<string, any>;
        },
    meta?: any,
    options?: LogWriteOptions
  ): Promise<LogEntry>;
  static listLogs(options?: ListLogsOptions): Promise<ListLogsResult>;
  static clearLogs(options?: ClearLogsOptions): Promise<ClearLogsResult>;
}

export default Logger;
