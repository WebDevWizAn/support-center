export type SiteRole = "content" | "replica";
export type SiteLanguage = "en" | "fr" | "de";

export interface HelpCenterSite {
  id: string;
  name: string;
  shop: string;
  domain: string;
  language: SiteLanguage;
  role: SiteRole;
}

export const CONTENT_SHOP = "7a640e-3.myshopify.com";
export const DEV_CONTENT_SHOP = "goc-front-end-development.myshopify.com";

export const HELP_CENTER_SITES: HelpCenterSite[] = [
  {
    id: "us",
    name: "United States",
    shop: CONTENT_SHOP,
    domain: "www.lymow.com",
    language: "en",
    role: "content",
  },
  {
    id: "fr",
    name: "France",
    shop: "lymow-fr.myshopify.com",
    domain: "fr.lymow.com",
    language: "fr",
    role: "replica",
  },
  {
    id: "de",
    name: "Germany",
    shop: "lymow-de.myshopify.com",
    domain: "de.lymow.com",
    language: "de",
    role: "replica",
  },
  {
    id: "eu",
    name: "Europe",
    shop: "lymow-eu.myshopify.com",
    domain: "eu.lymow.com",
    language: "en",
    role: "replica",
  },
  {
    id: "uk",
    name: "United Kingdom",
    shop: "lymow-uk.myshopify.com",
    domain: "uk.lymow.com",
    language: "en",
    role: "replica",
  },
  {
    id: "au",
    name: "Australia",
    shop: "lymow-au.myshopify.com",
    domain: "au.lymow.com",
    language: "en",
    role: "replica",
  },
];

export const APP_PROXY_PATH = "/apps/help-center";
export const APP_PROXY_SCOPE = "write_app_proxy";

export function normalizeShopDomain(shop: string | null | undefined): string {
  return String(shop ?? "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/$/, "");
}

export function isContentShop(shop: string | null | undefined): boolean {
  const domain = normalizeShopDomain(shop);
  return domain === CONTENT_SHOP || domain === DEV_CONTENT_SHOP;
}

export function getSiteByShop(
  shop: string | null | undefined,
): HelpCenterSite | null {
  const domain = normalizeShopDomain(shop);
  return HELP_CENTER_SITES.find((site) => site.shop === domain) ?? null;
}

export function siteLanguageForShop(
  shop: string | null | undefined,
): SiteLanguage {
  return getSiteByShop(shop)?.language ?? "en";
}

const DEV_SITE: HelpCenterSite = {
  id: "dev",
  name: "Development",
  shop: DEV_CONTENT_SHOP,
  domain: DEV_CONTENT_SHOP,
  language: "en",
  role: "content",
};

export function managedSites(currentShop: string | null | undefined): HelpCenterSite[] {
  return normalizeShopDomain(currentShop) === DEV_CONTENT_SHOP
    ? [DEV_SITE, ...HELP_CENTER_SITES]
    : HELP_CENTER_SITES;
}

export function appInstallUrl(shop: string, clientId: string): string {
  const store = normalizeShopDomain(shop).replace(/\.myshopify\.com$/, "");
  if (!store || !clientId) return "";
  return `https://admin.shopify.com/store/${encodeURIComponent(store)}/oauth/install?client_id=${encodeURIComponent(clientId)}`;
}

export function replicaSites(): HelpCenterSite[] {
  return HELP_CENTER_SITES.filter((site) => site.role === "replica");
}
