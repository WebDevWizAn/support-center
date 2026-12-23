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
import { useI18n } from "../i18n/use-i18n";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const locale = getSessionLocale(session, request);

  const [{ products, groups }, storefront] = await Promise.all([
    loadProductContent(admin, locale),
    ensureHelpCenterStorefront(admin),
  ]);
  const totalEntries = groups.reduce(
    (sum, group) => sum + group.entries.length,
    0,
  );

  return {
    totalEntries,
    productCards: toProductCards(products, groups),
    storefront,
    locale,
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, scopes } = await authenticate.admin(request);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");

  if (intent === "grant-storefront-scopes") {
    await scopes.request([...STOREFRONT_SETUP_SCOPES]);
  }

  const storefront = await ensureHelpCenterStorefront(admin);
  return { storefront };
};

export default function Dashboard() {
  const { totalEntries, productCards, storefront } =
    useLoaderData<typeof loader>();
  const { t } = useI18n();
  const navigate = useNavigate();
  const fetcher = useFetcher<typeof action>();
  const setup = fetcher.data?.storefront ?? storefront;
  const busy = fetcher.state !== "idle";

  return (
    <s-page heading={t("dashboard.title")} inlineSize="large">
      <s-section heading={t("products.dashboardHeading")}>
        <s-stack gap="base">
          <s-paragraph>{t("products.intro")}</s-paragraph>
          <s-text tone="neutral">
            {t("dashboard.totalEntries", { count: totalEntries })}
          </s-text>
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
          <s-ordered-list>
            <s-list-item>{t("dashboard.storefrontStep4")}</s-list-item>
            <s-list-item>{t("dashboard.storefrontStep5")}</s-list-item>
          </s-ordered-list>
        </s-stack>
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
