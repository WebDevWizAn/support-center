import { normalizeShopDomain } from "./sites.shared";

interface ShopRow {
  shop: string;
}

async function listD1Shops(db: D1Database): Promise<string[]> {
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS Session (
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
      )`,
    )
    .run();

  const result = await db
    .prepare(
      `SELECT DISTINCT shop FROM Session
       WHERE isOnline = 0 AND accessToken IS NOT NULL AND accessToken != ''`,
    )
    .all<ShopRow>();

  return (result.results ?? []).map((row) => normalizeShopDomain(row.shop));
}

async function listPrismaShops(): Promise<string[]> {
  const { default: prisma } = await import("../db.server");
  const rows = await prisma.session.findMany({
    where: { isOnline: false },
    select: { shop: true, accessToken: true },
  });

  return [
    ...new Set(
      rows
        .filter((row) => Boolean(row.accessToken))
        .map((row) => normalizeShopDomain(row.shop)),
    ),
  ];
}

export async function listInstalledShops(): Promise<string[]> {
  const shops = globalThis.__SHOPIFY_D1__
    ? await listD1Shops(globalThis.__SHOPIFY_D1__)
    : await listPrismaShops();

  return [...new Set(shops.filter(Boolean))];
}

export async function hasInstalledShop(shop: string): Promise<boolean> {
  const domain = normalizeShopDomain(shop);
  const shops = await listInstalledShops();
  return shops.includes(domain);
}
