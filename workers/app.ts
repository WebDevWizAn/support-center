import { createRequestHandler, type ServerBuild } from "react-router";

interface WorkersAiBinding {
  run(model: string, input: Record<string, unknown>): Promise<unknown>;
}

interface Env {
  DB: D1Database;
  AI?: WorkersAiBinding;
  SHOPIFY_API_KEY?: string;
  SHOPIFY_API_SECRET?: string;
  SHOPIFY_APP_URL?: string;
  SCOPES?: string;
  SHOP_CUSTOM_DOMAIN?: string;
  OPENAI_API_KEY?: string;
  OPENAI_MODEL?: string;
  AI_API_KEY?: string;
}

const requestHandler = createRequestHandler(
  () =>
    import("virtual:react-router/server-build") as unknown as Promise<ServerBuild>,
  import.meta.env.MODE,
);

function applyEnv(env: Env) {
  globalThis.__SHOPIFY_D1__ = env.DB;
  globalThis.__SHOPIFY_AI__ = env.AI;
  const pairs: Array<[string, string | undefined]> = [
    ["SHOPIFY_API_KEY", env.SHOPIFY_API_KEY],
    ["SHOPIFY_API_SECRET", env.SHOPIFY_API_SECRET],
    ["SHOPIFY_APP_URL", env.SHOPIFY_APP_URL],
    ["SCOPES", env.SCOPES],
    ["SHOP_CUSTOM_DOMAIN", env.SHOP_CUSTOM_DOMAIN],
    ["OPENAI_API_KEY", env.OPENAI_API_KEY],
    ["OPENAI_MODEL", env.OPENAI_MODEL],
    ["AI_API_KEY", env.AI_API_KEY],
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
