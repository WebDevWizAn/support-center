import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useLoaderData, useNavigate } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import { getSessionLocale } from "../i18n/index.server";
import ProductCardGrid from "../components/ProductCardGrid";
import {
  loadProductContent,
  toProductCards,
} from "../utils/product-content.server";
import { useI18n } from "../i18n/use-i18n";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const locale = getSessionLocale(session, request);

  const { products, groups } = await loadProductContent(admin, locale);
  const counts = groups.map((group) => ({
    key: group.key,
    heading: group.heading,
    description: group.description,
    count: group.entries.length,
  }));
  const totalEntries = counts.reduce((sum, item) => sum + item.count, 0);

  return {
    counts,
    totalEntries,
    productCards: toProductCards(products, groups),
    locale,
  };
};

export default function Dashboard() {
  const { counts, totalEntries, productCards } = useLoaderData<typeof loader>();
  const { t } = useI18n();
  const navigate = useNavigate();

  return (
    <s-page heading={t("dashboard.title")} inlineSize="large">
      <s-section heading={t("zendeskImport.title")}>
        <s-stack gap="base">
          <s-paragraph>{t("zendeskImport.dashboardBody")}</s-paragraph>
          <s-button variant="primary" onClick={() => navigate("/app/import")}>
            {t("zendeskImport.open")}
          </s-button>
        </s-stack>
      </s-section>

      <s-section heading={t("dashboard.overviewHeading")}>
        <s-stack gap="base">
          <s-paragraph>{t("dashboard.welcomeBody")}</s-paragraph>
          <s-text tone="neutral">
            {t("dashboard.totalEntries", { count: totalEntries })}
          </s-text>
          <s-grid
            gridTemplateColumns="repeat(auto-fit, minmax(240px, 1fr))"
            gap="base"
          >
            {counts.map((item) => (
              <s-box
                key={item.key}
                background="subdued"
                borderWidth="base"
                borderColor="base"
                borderRadius="base"
                padding="base"
              >
                <s-stack gap="small">
                  <s-stack
                    direction="inline"
                    justifyContent="space-between"
                    alignItems="center"
                  >
                    <s-heading>{item.heading}</s-heading>
                    <s-badge>
                      {t("dashboard.entries", { count: item.count })}
                    </s-badge>
                  </s-stack>
                  <s-paragraph>{item.description}</s-paragraph>
                </s-stack>
              </s-box>
            ))}
          </s-grid>
        </s-stack>
      </s-section>

      <s-section heading={t("products.dashboardHeading")}>
        <s-stack gap="base">
          <s-paragraph>{t("products.intro")}</s-paragraph>
          <ProductCardGrid products={productCards} />
        </s-stack>
      </s-section>

      <s-section heading={t("dashboard.storefrontHeading")}>
        <s-stack gap="base">
          <s-paragraph>{t("dashboard.storefrontIntro")}</s-paragraph>
          <s-ordered-list>
            <s-list-item>{t("dashboard.storefrontStep1")}</s-list-item>
            <s-list-item>{t("dashboard.storefrontStep2")}</s-list-item>
            <s-list-item>{t("dashboard.storefrontStep3")}</s-list-item>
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
