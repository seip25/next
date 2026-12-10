export interface CacheSetOptions {
  ttl?: number;
  tags?: Array<string | { getCacheTag?: () => string }>;
}

export interface CacheConfigureOptions {
  prefix?: string | null;
  driver?: "memory" | "redis" | null;
  url?: string;
  host?: string;
  port?: number;
  username?: string;
  password?: string;
  db?: number;
  tls?: boolean;
  maxEntries?: number;
  defaultTtl?: number;
  timeoutMs?: number;
}

export interface CacheStats {
  driver: "memory" | "redis";
  prefix: string;
  hits: number;
  misses: number;
  size: number;
  tagCount: number;
  maxEntries: number;
  redisUrl?: string;
}

export declare class Cache {
  static prefix(): string;
  static setPrefix(prefix: string | null): string;
  static configure(options?: CacheConfigureOptions): CacheStats;
  static driver(): "memory" | "redis";
  static tag(name: string): string;
  static tags(...items: any[]): string[];
  static key(...parts: Array<string | number>): string;
  static applyTags(...tags: any[]): Promise<string[]>;
  static life(profile: string | Record<string, any>): Promise<void>;
  static get<T = any>(key: string): Promise<T | null>;
  static set(key: string, value: any, options?: number | CacheSetOptions): Promise<boolean>;
  static has(key: string): Promise<boolean>;
  static del(key: string): Promise<boolean>;
  static remember<T = any>(
    key: string,
    ttlOrOptions: number | CacheSetOptions,
    factory: () => Promise<T> | T,
    extraOptions?: CacheSetOptions
  ): Promise<T>;
  static invalidateTag(tag: string | { getCacheTag?: () => string }): Promise<number>;
  static revalidate(tagsOrModels: any, profile?: string): Promise<string[]>;
  static update(tagsOrModels: any): Promise<string[]>;
  static clear(): Promise<{ cleared: number; prefix: string; driver: "memory" | "redis" }>;
  static ping(): Promise<{ ok: boolean; driver: "memory" | "redis"; prefix: string; latencyMs: number; error?: string }>;
  static disconnect(): Promise<void>;
  static stats(): CacheStats;
}

export default Cache;
