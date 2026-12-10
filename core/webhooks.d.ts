export interface WebhookVerifyResult {
  valid: boolean;
  timestamp?: number;
  scheme?: string;
  reason?: string;
}

export interface WebhookSendOptions {
  secret?: string;
  event?: string;
  id?: string;
  raw?: boolean;
  retries?: number;
  backoffMs?: number;
  timeoutMs?: number;
  headers?: Record<string, string>;
  fetchImpl?: typeof fetch;
}

export interface WebhookSendResult {
  ok: boolean;
  status: number;
  attempts: number;
  id: string;
  error?: string;
  responseText?: string;
}

export declare class Webhooks {
  static sign(
    payload: string | Buffer | Record<string, any>,
    secret: string,
    options?: { timestamp?: number; format?: "t-v1" | "sha256" }
  ): string;
  static verify(
    payload: string | Buffer | Record<string, any>,
    signatureOrRequest: string | Request | Headers | Record<string, string>,
    secret: string,
    options?: { toleranceSeconds?: number; nowSeconds?: number; headerName?: string }
  ): WebhookVerifyResult;
  static send(url: string, payload: any, options?: WebhookSendOptions): Promise<WebhookSendResult>;
}

export declare class ApiKey {
  static generate(options?: { prefix?: string; bytes?: number; pepper?: string }): {
    key: string;
    prefix: string;
    hash: string;
  };
  static hash(rawKey: string, pepper?: string): string;
  static verify(rawKey: string, storedHash: string, pepper?: string): boolean;
  static extract(requestOrHeaders: Request | Headers | Record<string, string>): string | null;
  static hasScope(keyRecord: { scopes?: string[] | string } | null | undefined, requiredScope: string): boolean;
}

export default { Webhooks, ApiKey };
