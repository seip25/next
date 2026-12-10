export interface QueueEnqueueOptions {
  queue?: string;
  delaySeconds?: number;
  delayMs?: number;
  maxAttempts?: number;
  runAt?: number | Date;
  db?: any;
  table?: string;
}

export interface QueueJobMeta {
  id: number | string;
  name: string;
  queue: string;
  attempts: number;
  maxAttempts: number;
}

export interface QueueStats {
  pending: number;
  processing: number;
  completed: number;
  failed: number;
  total: number;
}

export declare class Queue {
  static useDatabase(db: any): typeof Queue;
  static setTable(tableName: string): string;
  static define<T = any>(name: string, handler: (payload: T, meta: QueueJobMeta) => Promise<any> | any): typeof Queue;
  static register<T = any>(name: string, handler: (payload: T, meta: QueueJobMeta) => Promise<any> | any): typeof Queue;
  static getHandler(name: string): ((payload: any, meta: QueueJobMeta) => Promise<any> | any) | null;
  static clearHandlers(): void;
  static enqueue(name: string, payload?: any, options?: QueueEnqueueOptions): Promise<{
    id: number | string | null;
    queue: string;
    name: string;
    status: string;
    runAt: number;
    maxAttempts: number;
  }>;
  static processNext(options?: { queue?: string; now?: number; backoffMs?: number; db?: any; table?: string }): Promise<{
    processed: boolean;
    id?: number | string;
    name?: string;
    status?: string;
    attempts?: number;
    error?: string;
  }>;
  static start(options?: { intervalMs?: number; concurrency?: number; queue?: string; immediate?: boolean; unref?: boolean; db?: any; table?: string }): typeof Queue;
  static stop(): void;
  static stats(options?: { queue?: string; db?: any; table?: string }): Promise<QueueStats>;
  static list(options?: { status?: string; queue?: string; name?: string; limit?: number; db?: any; table?: string }): Promise<any[]>;
  static retry(jobId: number | string, options?: { db?: any; table?: string }): Promise<any>;
}

export default Queue;
