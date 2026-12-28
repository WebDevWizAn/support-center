import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { useFetcher, useLoaderData, useNavigate } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import { getSessionLocale } from "../i18n/index.server";
import ProductCardGrid from "../components/ProductCardGrid";
import {
  loadProductContent,
  toProductCards,
} from "../utils/product-content.server";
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
      productCards: [],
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
    productCards: toProductCards(products, groups),
    storefront,
    proxyReady,
    locale,
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, session, scopes } = await authenticate.admin(request);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");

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
    productCards,
    storefront,
    proxyReady,
  } = useLoaderData<typeof loader>();
  const { t } = useI18n();
  const navigate = useNavigate();
  const fetcher = useFetcher<typeof action>();
  const setup = fetcher.data?.storefront ?? storefront;
  const proxyGranted = fetcher.data?.proxyReady ?? proxyReady;
  const busy = fetcher.state !== "idle";

  return (
    <s-page heading={t("dashboard.title")} inlineSize="large">
      {contentShop ? (
        <>
          <s-section heading={t("products.dashboardHeading")}>
            <s-stack gap="base">
              <s-paragraph>{t("products.intro")}</s-paragraph>
              <s-text tone="neutral">
                {t("dashboard.totalEntries", { count: totalEntries })}
              </s-text>
              <s-button variant="primary" onClick={() => navigate("/app/products")}>
                {t("productAdmin.open")}
              </s-button>
              <ProductCardGrid products={productCards} />
            </s-stack>
          </s-section>

          <s-section heading={t("zendeskImport.title")}>
            <s-stack gap="base">
              <s-paragraph>{t("zendeskImport.dashboardBody")}</s-paragraph>
              <s-button variant="primary" onClick={() => navigate("/app/import")}>
                {t("zendeskImport.open")}
              </s-button>
            </s-stack>
          </s-section>

          <s-section heading={t("nav.translations")}>
            <s-stack gap="base">
              <s-paragraph>{t("translations.dashboardBody")}</s-paragraph>
              <s-button variant="primary" onClick={() => navigate("/app/translations")}>
                {t("translations.open")}
              </s-button>
            </s-stack>
          </s-section>

          <s-section heading={t("sites.title")}>
            <s-stack gap="base">
              <s-paragraph>{t("sites.dashboardBody")}</s-paragraph>
              <s-button variant="primary" onClick={() => navigate("/app/sites")}>
                {t("sites.open")}
              </s-button>
            </s-stack>
          </s-section>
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
