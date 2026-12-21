import { createRequestHandler, type ServerBuild } from "react-router";

interface Env {
  DB: D1Database;
  SHOPIFY_API_KEY?: string;
  SHOPIFY_API_SECRET?: string;
  SHOPIFY_APP_URL?: string;
  SCOPES?: string;
  SHOP_CUSTOM_DOMAIN?: string;
}

const requestHandler = createRequestHandler(
  () =>
    import("virtual:react-router/server-build") as unknown as Promise<ServerBuild>,
  import.meta.env.MODE,
);

function applyEnv(env: Env) {
  globalThis.__SHOPIFY_D1__ = env.DB;
  const pairs: Array<[string, string | undefined]> = [
    ["SHOPIFY_API_KEY", env.SHOPIFY_API_KEY],
    ["SHOPIFY_API_SECRET", env.SHOPIFY_API_SECRET],
    ["SHOPIFY_APP_URL", env.SHOPIFY_APP_URL],
    ["SCOPES", env.SCOPES],
    ["SHOP_CUSTOM_DOMAIN", env.SHOP_CUSTOM_DOMAIN],
  ];
  for (const [key, value] of pairs) {
    if (value) process.env[key] = value;
  }
}

export default {
  async fetch(request: Request, env: Env) {
    applyEnv(env);
    return requestHandler(request);
  },
};
