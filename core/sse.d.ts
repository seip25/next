export interface SseEventOptions {
  event?: string;
  id?: string | number;
  retry?: number;
}

export interface SseStreamContext {
  send: (data: any, eventOrOpts?: string | SseEventOptions) => boolean;
  comment: (text?: string) => boolean;
  close: () => void;
  signal: AbortSignal;
}

export declare class Sse {
  static formatEvent(data: any, options?: SseEventOptions): string;
  static stream(
    setupFn: (ctx: SseStreamContext) => void | (() => void) | Promise<void | (() => void)>,
    options?: { request?: Request | null; heartbeatMs?: number; headers?: Record<string, string>; status?: number }
  ): Response;
  static subscribe(channel: string, listener: (msg: { data: any; event: string | null }) => void): () => void;
  static publish(channel: string, eventOrData: any, data?: any): number;
  static channelResponse(
    channel: string,
    request?: Request | null,
    options?: {
      heartbeatMs?: number;
      headers?: Record<string, string>;
      initialEvent?: { event?: string; data?: any };
    }
  ): Response;
}

export default Sse;
