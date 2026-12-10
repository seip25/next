export interface BackupFileInfo {
  filename: string;
  path: string;
  size: number;
  gzip: boolean;
  type: "sqlite" | "sql";
  createdAt: string;
}

export interface BackupCreateResult {
  path: string;
  filename: string;
  dir: string;
  type: string;
  gzip: boolean;
  size: number;
  pruned: string[];
}

export declare class Backup {
  static getBackupDir(dir?: string | null): string;
  static list(options?: { dir?: string | null }): Promise<BackupFileInfo[]>;
  static create(options?: {
    dir?: string | null;
    db?: any;
    gzip?: boolean;
    keep?: number;
    prefix?: string;
  }): Promise<BackupCreateResult>;
  static restore(
    backupFile: string,
    options?: { dir?: string | null; db?: any }
  ): Promise<{ restoredFrom: string; target?: string; type: string; bytes: number }>;
}

export default Backup;
