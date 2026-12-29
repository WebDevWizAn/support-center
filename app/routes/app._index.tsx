import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { useFetcher, useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import { getSessionLocale } from "../i18n/index.server";
import { createTranslator } from "../i18n/translator";
import ProductManager from "../components/ProductManager";
import ProductAdminTabs from "../components/ProductAdminTabs";
import {
  loadProductContent,
  toManagedProducts,
} from "../utils/product-content.server";
import {
  createSupportProduct,
  deleteSupportProduct,
  updateSupportProduct,
} from "../utils/support-products.server";
import type { ProductActionResult } from "../utils/products.shared";
import {
  ensureHelpCenterStorefront,
  STOREFRONT_SETUP_SCOPES,
} from "../utils/help-center-storefront.server";
import { APP_PROXY_SCOPE, getSiteByShop, isContentShop } from "../utils/sites.shared";
import { useI18n } from "../i18n/use-i18n";

function hasAppProxyScope(scope: string | undefined): boolean {
  return (scope ?? "")
    .split(",")
    .map((item) => item.trim())
    .includes(APP_PROXY_SCOPE);
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const locale = getSessionLocale(session, request);
  const contentShop = isContentShop(session.shop);
  const site = getSiteByShop(session.shop);
  const proxyReady = hasAppProxyScope(session.scope);

  if (!contentShop) {
    const storefront = await ensureHelpCenterStorefront(admin);
    return {
      contentShop,
      siteName: site?.name ?? session.shop,
      siteLanguage: site?.language ?? "en",
      totalEntries: 0,
      products: [],
      storefront,
      proxyReady,
      locale,
    };
  }

  const [{ products, groups }, storefront] = await Promise.all([
    loadProductContent(admin, locale),
    ensureHelpCenterStorefront(admin),
  ]);
  const totalEntries = groups.reduce(
    (sum, group) => sum + group.entries.length,
    0,
  );

  return {
    contentShop,
    siteName: site?.name ?? "United States",
    siteLanguage: site?.language ?? "en",
    totalEntries,
    products: toManagedProducts(products, groups),
    storefront,
    proxyReady,
    locale,
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, session, scopes, redirect } = await authenticate.admin(request);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");

  if (intent === "create" || intent === "update" || intent === "delete") {
    if (!isContentShop(session.shop)) {
      throw redirect("/app");
    }
    const locale = getSessionLocale(session, request);
    const t = createTranslator(locale);
    const result = (ok: boolean, message: string): ProductActionResult => ({
      ok,
      intent,
      message,
    });

    try {
      let message: string;
      if (intent === "create") {
        await createSupportProduct(admin, form, t);
        message = t("productAdmin.created");
      } else if (intent === "update") {
        await updateSupportProduct(admin, form, t);
        message = t("productAdmin.updated");
      } else {
        await deleteSupportProduct(admin, form, t);
        message = t("productAdmin.deleted");
      }
      await loadProductContent(admin, locale);
      return result(true, message);
    } catch (error) {
      return result(
        false,
        error instanceof Error && error.message
          ? error.message
          : t("messages.somethingWrong"),
      );
    }
  }

  if (intent === "grant-storefront-scopes") {
    await scopes.request([...STOREFRONT_SETUP_SCOPES]);
  }

  if (intent === "grant-app-proxy") {
    await scopes.request([APP_PROXY_SCOPE]);
  }

  const storefront = await ensureHelpCenterStorefront(admin);
  return { storefront, proxyReady: hasAppProxyScope(session.scope) };
};

export default function Dashboard() {
  const {
    contentShop,
    siteName,
    siteLanguage,
    totalEntries,
    products,
    storefront,
    proxyReady,
  } = useLoaderData<typeof loader>();
  const { t } = useI18n();
  const fetcher = useFetcher<typeof action>();
  const setupData =
    fetcher.data && "storefront" in fetcher.data ? fetcher.data : undefined;
  const setup = setupData?.storefront ?? storefront;
  const proxyGranted = setupData?.proxyReady ?? proxyReady;
  const busy = fetcher.state !== "idle";

  return (
    <s-page
      heading={contentShop ? t("productAdmin.title") : t("dashboard.title")}
      inlineSize="large"
    >
      {contentShop ? (
        <>
          <ProductAdminTabs active="products" />
          <ProductManager products={products} totalEntries={totalEntries} />
        </>
      ) : (
        <s-section heading={t("sites.replicaHeading")}>
          <s-stack gap="base">
            <s-banner heading={t("sites.replicaHeading")} tone="info">
              {t("sites.replicaBody", {
                site: siteName,
                language: siteLanguage.toUpperCase(),
              })}
            </s-banner>
            <s-paragraph>{t("sites.replicaRenderOnly")}</s-paragraph>
            {!proxyGranted ? (
              <s-banner heading={t("sites.title")} tone="warning">
                {t("sites.proxyScopeMissing")}
                <s-button
                  slot="secondary-actions"
                  variant="secondary"
                  disabled={busy}
                  onClick={() =>
                    fetcher.submit(
                      { intent: "grant-app-proxy" },
                      { method: "POST" },
                    )
                  }
                >
                  {t("sites.proxyScopeGrant")}
                </s-button>
              </s-banner>
            ) : null}
          </s-stack>
        </s-section>
      )}

      <s-section heading={t("dashboard.storefrontHeading")}>
        <s-stack gap="base">
          <s-paragraph>{t("dashboard.storefrontIntro")}</s-paragraph>
          {setup.status === "ready" && setup.pageUrl ? (
            <s-banner heading={t("dashboard.storefrontHeading")} tone="success">
              {t("dashboard.storefrontReady", { url: setup.pageUrl })}
              <s-button
                slot="secondary-actions"
                variant="secondary"
                href={setup.pageUrl}
                target="_blank"
              >
                {t("dashboard.storefrontOpen")}
              </s-button>
            </s-banner>
          ) : null}
          {setup.status === "needs_scopes" ? (
            <s-banner heading={t("dashboard.storefrontHeading")} tone="warning">
              {t("dashboard.storefrontNeedsScopes")}
              <s-button
                slot="secondary-actions"
                variant="secondary"
                disabled={busy}
                onClick={() =>
                  fetcher.submit(
                    { intent: "grant-storefront-scopes" },
                    { method: "POST" },
                  )
                }
              >
                {t("dashboard.storefrontGrantScopes")}
              </s-button>
            </s-banner>
          ) : null}
          {setup.status === "error" ? (
            <s-banner heading={t("dashboard.storefrontHeading")} tone="critical">
              {t("dashboard.storefrontError", {
                message: setup.error || "",
              })}
              <s-button
                slot="secondary-actions"
                variant="secondary"
                disabled={busy}
                onClick={() =>
                  fetcher.submit(
                    { intent: "setup-storefront" },
                    { method: "POST" },
                  )
                }
              >
                {t("dashboard.storefrontRetry")}
              </s-button>
            </s-banner>
          ) : null}
          {contentShop ? (
            <s-ordered-list>
              <s-list-item>{t("dashboard.storefrontStep4")}</s-list-item>
              <s-list-item>{t("dashboard.storefrontStep5")}</s-list-item>
            </s-ordered-list>
          ) : null}
        </s-stack>
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
