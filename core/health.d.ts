export interface HealthCheckOptions {
  checkDb?: boolean;
  checkCache?: boolean;
  includeSystem?: boolean;
  checks?: Record<string, () => Promise<boolean | Record<string, any>> | boolean | Record<string, any>>;
  db?: any;
}

export interface HealthReport {
  ok: boolean;
  status: "ok" | "degraded" | "error";
  httpStatus: number;
  timestamp: string;
  uptimeSeconds: number;
  checks: Record<string, any>;
  system?: any;
}

export declare class Health {
  static check(options?: HealthCheckOptions): Promise<HealthReport>;
  static handler(options?: HealthCheckOptions): (request?: Request) => Promise<Response>;
}

export default Health;
