declare global {
  // eslint-disable-next-line no-var
  var __SHOPIFY_D1__: D1Database | undefined;
  // eslint-disable-next-line no-var
  var __SHOPIFY_AI__:
    | {
        run(model: string, input: Record<string, unknown>): Promise<unknown>;
      }
    | undefined;
}

interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
}

interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = unknown>(column?: string): Promise<T | null>;
  run<T = unknown>(): Promise<D1Result<T>>;
  all<T = unknown>(): Promise<D1Result<T>>;
}

interface D1Result<T = unknown> {
  results?: T[];
  success: boolean;
}

declare module "virtual:react-router/server-build" {
  const build: unknown;
  export = build;
}

declare module "cloudflare:workers" {
  export const env: {
    DB: D1Database;
    AI?: {
      run(model: string, input: Record<string, unknown>): Promise<unknown>;
    };
    SHOPIFY_API_KEY?: string;
    SHOPIFY_API_SECRET?: string;
    SHOPIFY_APP_URL?: string;
    SCOPES?: string;
    SHOP_CUSTOM_DOMAIN?: string;
    OPENAI_API_KEY?: string;
    OPENAI_MODEL?: string;
    AI_API_KEY?: string;
  };
}
