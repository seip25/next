export interface SecurityHeadersOptions {
  frameOptions?: string | false;
  referrerPolicy?: string;
  permissionsPolicy?: string;
  coop?: string | false;
  hsts?: boolean | string;
  csp?: boolean | string | Record<string, string | string[] | false | null>;
  cspReportOnly?: boolean;
  nonce?: string;
  xssProtection?: string;
  extra?: Record<string, string>;
}

export interface VerifyOriginOptions {
  allowedOrigins?: string[];
  allowMissingOrigin?: boolean;
  checkSafeMethods?: boolean;
}

export interface VerifyOriginResult {
  ok: boolean;
  reason?: string;
  origin?: string;
  expected?: string;
}

export declare class Security {
  static generateNonce(bytes?: number): string;
  static headers(options?: SecurityHeadersOptions): Record<string, string>;
  static toNextHeaders(options?: SecurityHeadersOptions): Array<{ key: string; value: string }>;
  static applyHeaders<T = Response>(
    response: T,
    options?: SecurityHeadersOptions & { overwrite?: boolean }
  ): T;
  static verifyOrigin(request: Request | { headers: any; method?: string }, options?: VerifyOriginOptions): VerifyOriginResult;
}

export default Security;
