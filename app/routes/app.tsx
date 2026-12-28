import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { Outlet, useLoaderData, useRouteError } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { AppProvider } from "@shopify/shopify-app-react-router/react";

import { authenticate } from "../shopify.server";
import { getSessionLocale } from "../i18n/index.server";
import { useI18n } from "../i18n/use-i18n";
import { isContentShop } from "../utils/sites.shared";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const locale = getSessionLocale(session, request);

  return {
    apiKey: process.env.SHOPIFY_API_KEY || "",
    locale,
    contentShop: isContentShop(session.shop),
  };
};

function AppNav({ contentShop }: { contentShop: boolean }) {
  const { t } = useI18n();

  return (
    <s-app-nav>
      <s-link href="/app">{t("nav.dashboard")}</s-link>
      {contentShop ? (
        <s-link href="/app/products">{t("nav.products")}</s-link>
      ) : null}
      {contentShop ? (
        <s-link href="/app/categories">{t("nav.categories")}</s-link>
      ) : null}
      {contentShop ? (
        <s-link href="/app/translations">{t("nav.translations")}</s-link>
      ) : null}
      {contentShop ? <s-link href="/app/import">{t("nav.import")}</s-link> : null}
      {contentShop ? <s-link href="/app/sites">{t("nav.sites")}</s-link> : null}
    </s-app-nav>
  );
}

export default function App() {
  const { apiKey, contentShop } = useLoaderData<typeof loader>();

  return (
    <AppProvider embedded apiKey={apiKey}>
      <AppNav contentShop={contentShop} />
      <Outlet />
    </AppProvider>
  );
}

export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
