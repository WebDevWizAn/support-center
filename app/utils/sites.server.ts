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
  HELP_CENTER_SITES,
  isContentShop,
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

async function inspectSite(
  site: HelpCenterSite,
  installedShops: Set<string>,
  currentShop: string,
  currentAdmin: AdminApiContext,
): Promise<SiteStatus> {
  const installed = installedShops.has(site.shop);
  if (!installed) {
    return {
      ...site,
      installed: false,
      storefront: null,
      error: null,
    };
  }

  try {
    const admin =
      site.shop === normalizeShopDomain(currentShop)
        ? currentAdmin
        : (await getShopAdmin(site.shop)).admin;
    const storefront = await inspectHelpCenterStorefront(admin);
    return {
      ...site,
      installed: true,
      storefront,
      error: storefront.status === "error" ? storefront.error : null,
    };
  } catch (error) {
    return {
      ...site,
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
  installed.add(currentShop);

  const [locales, translations, sites] = await Promise.all([
    loadShopLocales(contentAdmin).catch(() => []),
    loadTranslationCompleteness(contentAdmin).catch(() => ({
      fr: { translated: 0, total: 0 },
      de: { translated: 0, total: 0 },
    })),
    Promise.all(
      HELP_CENTER_SITES.map((site) =>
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
