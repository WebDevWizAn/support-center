import type { AdminApiContext } from "@shopify/shopify-app-react-router/server";
import { getShopAdmin } from "./content-shop.server";
import { loadTranslationCompleteness } from "./help-center-payload.server";
import {
  ensureHelpCenterStorefront,
  inspectHelpCenterStorefront,
  type HelpCenterStorefrontResult,
} from "./help-center-storefront.server";
import { listInstalledShops } from "./installed-shops.server";
import {
  appInstallUrl,
  HELP_CENTER_SITES,
  isContentShop,
  managedSites,
  normalizeShopDomain,
  type HelpCenterSite,
  type SiteLanguage,
  type SiteRole,
} from "./sites.shared";
import { loadShopLocales } from "./translations.server";

export interface SiteStatus {
  id: string;
  name: string;
  shop: string;
  domain: string;
  language: SiteLanguage;
  role: SiteRole;
  installed: boolean;
  installUrl: string;
  storefront: HelpCenterStorefrontResult | null;
  error: string | null;
}

export interface SiteManagementSnapshot {
  contentShop: string;
  contentInstalled: boolean;
  locales: { fr: boolean; de: boolean };
  translations: Record<"fr" | "de", { translated: number; total: number }>;
  sites: SiteStatus[];
}

function languageBase(locale: string): string {
  return locale.toLowerCase().split("-")[0] ?? locale.toLowerCase();
}

async function adminForSite(
  shop: string,
  currentShop: string,
  currentAdmin: AdminApiContext,
): Promise<AdminApiContext> {
  return shop === normalizeShopDomain(currentShop)
    ? currentAdmin
    : (await getShopAdmin(shop)).admin;
}

async function inspectSite(
  site: HelpCenterSite,
  installedShops: Set<string>,
  currentShop: string,
  currentAdmin: AdminApiContext,
): Promise<SiteStatus> {
  const base = {
    ...site,
    installUrl: appInstallUrl(site.shop, process.env.SHOPIFY_API_KEY ?? ""),
  };
  const installed = installedShops.has(site.shop);
  if (!installed) {
    return {
      ...base,
      installed: false,
      storefront: null,
      error: null,
    };
  }

  try {
    const admin = await adminForSite(site.shop, currentShop, currentAdmin);
    const storefront = await inspectHelpCenterStorefront(admin);
    return {
      ...base,
      installed: true,
      storefront,
      error: storefront.status === "error" ? storefront.error : null,
    };
  } catch (error) {
    return {
      ...base,
      installed: true,
      storefront: null,
      error: error instanceof Error ? error.message : "site_status_failed",
    };
  }
}

export async function loadSiteManagementSnapshot(
  contentAdmin: AdminApiContext,
  currentShop: string,
): Promise<SiteManagementSnapshot> {
  const installed = new Set(await listInstalledShops());
  installed.add(normalizeShopDomain(currentShop));

  const [locales, translations, sites] = await Promise.all([
    loadShopLocales(contentAdmin).catch(() => []),
    loadTranslationCompleteness(contentAdmin).catch(() => ({
      fr: { translated: 0, total: 0 },
      de: { translated: 0, total: 0 },
    })),
    Promise.all(
      managedSites(currentShop).map((site) =>
        inspectSite(site, installed, currentShop, contentAdmin),
      ),
    ),
  ]);

  return {
    contentShop: currentShop,
    contentInstalled: installed.has(currentShop) || isContentShop(currentShop),
    locales: {
      fr: locales.some((item) => languageBase(item.locale) === "fr"),
      de: locales.some((item) => languageBase(item.locale) === "de"),
    },
    translations,
    sites,
  };
}

export type SitePageInstallResult =
  | { site: HelpCenterSite; outcome: "ready" }
  | { site: HelpCenterSite; outcome: "not_installed" }
  | { site: HelpCenterSite; outcome: "needs_scopes" }
  | { site: HelpCenterSite; outcome: "error"; error: string }
  | { site: null; outcome: "unknown_site" };

export async function installSitePage(
  siteId: string,
  currentAdmin: AdminApiContext,
  currentShop: string,
): Promise<SitePageInstallResult> {
  const site = managedSites(currentShop).find((item) => item.id === siteId);
  if (!site) return { site: null, outcome: "unknown_site" };

  const installed =
    site.shop === normalizeShopDomain(currentShop) ||
    (await listInstalledShops()).includes(site.shop);
  if (!installed) return { site, outcome: "not_installed" };

  try {
    const admin = await adminForSite(site.shop, currentShop, currentAdmin);
    const storefront = await ensureHelpCenterStorefront(admin);
    if (storefront.status === "ready") return { site, outcome: "ready" };
    if (storefront.status === "needs_scopes") {
      return { site, outcome: "needs_scopes" };
    }
    return {
      site,
      outcome: "error",
      error: storefront.error || "storefront_setup_failed",
    };
  } catch (error) {
    return {
      site,
      outcome: "error",
      error: error instanceof Error ? error.message : "storefront_setup_failed",
    };
  }
}

export async function setupInstalledReplicaStorefronts(): Promise<
  Array<{
    shop: string;
    status: HelpCenterStorefrontResult["status"];
    error: string | null;
  }>
> {
  const installed = new Set(await listInstalledShops());
  const replicas = HELP_CENTER_SITES.filter(
    (site) => site.role === "replica" && installed.has(site.shop),
  );

  return Promise.all(
    replicas.map(async (site) => {
      try {
        const { admin } = await getShopAdmin(site.shop);
        const storefront = await ensureHelpCenterStorefront(admin);
        return {
          shop: site.shop,
          status: storefront.status,
          error: storefront.error,
        };
      } catch (error) {
        return {
          shop: site.shop,
          status: "error" as const,
          error: error instanceof Error ? error.message : "storefront_setup_failed",
        };
      }
    }),
  );
}
