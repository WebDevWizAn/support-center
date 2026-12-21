import { Session } from "@shopify/shopify-api";
import type { SessionStorage } from "@shopify/shopify-app-session-storage";

interface SessionRow {
  id: string;
  shop: string;
  state: string;
  isOnline: number;
  scope: string | null;
  expires: number | null;
  accessToken: string;
  userId: string | null;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  accountOwner: number;
  locale: string | null;
  collaborator: number | null;
  emailVerified: number | null;
  refreshToken: string | null;
  refreshTokenExpires: number | null;
}

const CREATE_SESSION_TABLE = `
CREATE TABLE IF NOT EXISTS Session (
  id TEXT NOT NULL PRIMARY KEY,
  shop TEXT NOT NULL,
  state TEXT NOT NULL,
  isOnline INTEGER NOT NULL DEFAULT 0,
  scope TEXT,
  expires INTEGER,
  accessToken TEXT NOT NULL,
  userId TEXT,
  firstName TEXT,
  lastName TEXT,
  email TEXT,
  accountOwner INTEGER NOT NULL DEFAULT 0,
  locale TEXT,
  collaborator INTEGER DEFAULT 0,
  emailVerified INTEGER DEFAULT 0,
  refreshToken TEXT,
  refreshTokenExpires INTEGER
)`;

export class D1SessionStorage implements SessionStorage {
  private ready: Promise<void>;

  constructor(private readonly db: D1Database) {
    this.ready = this.db.prepare(CREATE_SESSION_TABLE).run().then(() => undefined);
  }

  async storeSession(session: Session): Promise<boolean> {
    await this.ready;
    const params = session.toObject();
    const user = params.onlineAccessInfo?.associated_user;

    await this.db
      .prepare(
        `INSERT INTO Session (
          id, shop, state, isOnline, scope, expires, accessToken, userId,
          firstName, lastName, email, accountOwner, locale, collaborator,
          emailVerified, refreshToken, refreshTokenExpires
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          shop = excluded.shop,
          state = excluded.state,
          isOnline = excluded.isOnline,
          scope = excluded.scope,
          expires = excluded.expires,
          accessToken = excluded.accessToken,
          userId = excluded.userId,
          firstName = excluded.firstName,
          lastName = excluded.lastName,
          email = excluded.email,
          accountOwner = excluded.accountOwner,
          locale = excluded.locale,
          collaborator = excluded.collaborator,
          emailVerified = excluded.emailVerified,
          refreshToken = excluded.refreshToken,
          refreshTokenExpires = excluded.refreshTokenExpires`,
      )
      .bind(
        session.id,
        session.shop,
        session.state,
        session.isOnline ? 1 : 0,
        session.scope ?? null,
        session.expires ? session.expires.getTime() : null,
        session.accessToken || "",
        user?.id != null ? String(user.id) : null,
        user?.first_name ?? null,
        user?.last_name ?? null,
        user?.email ?? null,
        user?.account_owner ? 1 : 0,
        user?.locale ?? null,
        user?.collaborator ? 1 : 0,
        user?.email_verified ? 1 : 0,
        params.refreshToken ?? null,
        params.refreshTokenExpires ? params.refreshTokenExpires.getTime() : null,
      )
      .run();

    return true;
  }

  async loadSession(id: string): Promise<Session | undefined> {
    await this.ready;
    const row = await this.db
      .prepare("SELECT * FROM Session WHERE id = ?")
      .bind(id)
      .first<SessionRow>();
    return row ? rowToSession(row) : undefined;
  }

  async deleteSession(id: string): Promise<boolean> {
    await this.ready;
    await this.db.prepare("DELETE FROM Session WHERE id = ?").bind(id).run();
    return true;
  }

  async deleteSessions(ids: string[]): Promise<boolean> {
    await this.ready;
    if (ids.length === 0) return true;
    await this.db.batch(
      ids.map((id) => this.db.prepare("DELETE FROM Session WHERE id = ?").bind(id)),
    );
    return true;
  }

  async findSessionsByShop(shop: string): Promise<Session[]> {
    await this.ready;
    const result = await this.db
      .prepare("SELECT * FROM Session WHERE shop = ?")
      .bind(shop)
      .all<SessionRow>();
    return (result.results ?? []).map(rowToSession);
  }
}

function rowToSession(row: SessionRow): Session {
  const sessionParams: Record<string, boolean | string | number> = {
    id: row.id,
    shop: row.shop,
    state: row.state,
    isOnline: Boolean(row.isOnline),
    userId: String(row.userId ?? ""),
    firstName: String(row.firstName ?? ""),
    lastName: String(row.lastName ?? ""),
    email: String(row.email ?? ""),
    locale: String(row.locale ?? ""),
    accountOwner: Boolean(row.accountOwner),
    collaborator: Boolean(row.collaborator),
    emailVerified: Boolean(row.emailVerified),
  };

  if (row.expires) sessionParams.expires = Number(row.expires);
  if (row.scope) sessionParams.scope = row.scope;
  if (row.accessToken) sessionParams.accessToken = row.accessToken;
  if (row.refreshToken) sessionParams.refreshToken = row.refreshToken;
  if (row.refreshTokenExpires) {
    sessionParams.refreshTokenExpires = Number(row.refreshTokenExpires);
  }

  return Session.fromPropertyArray(Object.entries(sessionParams), true);
}
