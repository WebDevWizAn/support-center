import type { SessionStorage } from "@shopify/shopify-app-session-storage";
import { D1SessionStorage } from "./d1-session-storage.server";

declare global {
  // Cloudflare Worker sets this before the React Router app handles a request.
  // eslint-disable-next-line no-var
  var __SHOPIFY_D1__: D1Database | undefined;
}

class LazySessionStorage implements SessionStorage {
  private inner: Promise<SessionStorage> | null = null;

  private getStorage(): Promise<SessionStorage> {
    if (!this.inner) {
      this.inner = globalThis.__SHOPIFY_D1__
        ? Promise.resolve(new D1SessionStorage(globalThis.__SHOPIFY_D1__))
        : import("./db.server").then(({ default: prisma }) => {
            return import("@shopify/shopify-app-session-storage-prisma").then(
              ({ PrismaSessionStorage }) => new PrismaSessionStorage(prisma),
            );
          });
    }
    return this.inner;
  }

  async storeSession(session: Parameters<SessionStorage["storeSession"]>[0]) {
    return (await this.getStorage()).storeSession(session);
  }

  async loadSession(id: string) {
    return (await this.getStorage()).loadSession(id);
  }

  async deleteSession(id: string) {
    return (await this.getStorage()).deleteSession(id);
  }

  async deleteSessions(ids: string[]) {
    return (await this.getStorage()).deleteSessions(ids);
  }

  async findSessionsByShop(shop: string) {
    return (await this.getStorage()).findSessionsByShop(shop);
  }
}

export const sessionStorage = new LazySessionStorage();
