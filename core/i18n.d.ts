export declare class I18n {
  locale: string;
  fallbackLocale: string;
  constructor(options?: {
    locale?: string;
    fallbackLocale?: string;
    messages?: Record<string, Record<string, any>>;
  });
  register(locale: string, messages: Record<string, any>): this;
  t(key: string, params?: Record<string, any>, localeOverride?: string | null): string;

  static setLocale(locale: string): string;
  static getLocale(): string;
  static setFallbackLocale(locale: string): string;
  static register(locale: string, messages: Record<string, any>): typeof I18n;
  static loadDir(dirPath: string): string[];
  static t(key: string, params?: Record<string, any>, localeOverride?: string | null): string;
  static createTranslator(locale: string): (key: string, params?: Record<string, any>) => string;
  static detectLocale(
    requestOrHeaders: Request | Headers | Record<string, string> | null,
    supported?: string[],
    defaultLocale?: string
  ): string;
  static clear(): void;
}

export default I18n;
