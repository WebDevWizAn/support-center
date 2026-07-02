import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { Outlet, useLoaderData, useRouteError } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { AppProvider } from "@shopify/shopify-app-react-router/react";

import { authenticate } from "../shopify.server";
import { getSessionLocale } from "../i18n/index.server";
import { useI18n } from "../i18n/use-i18n";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const locale = getSessionLocale(session, request);

  return { apiKey: process.env.SHOPIFY_API_KEY || "", locale };
};

function AppNav() {
  const { t } = useI18n();

  return (
    <s-app-nav>
      <s-link href="/app">{t("nav.dashboard")}</s-link>
      <s-link href="/app/content/faq">{t("nav.faq")}</s-link>
      <s-link href="/app/content/videos">{t("nav.videos")}</s-link>
      <s-link href="/app/content/tutorials">{t("nav.tutorials")}</s-link>
      <s-link href="/app/content/troubleshooting">{t("nav.troubleshooting")}</s-link>
      <s-link href="/app/content/manuals">{t("nav.manuals")}</s-link>
      <s-link href="/app/content/firmware">{t("nav.firmware")}</s-link>
    </s-app-nav>
  );
}

export default function App() {
  const { apiKey } = useLoaderData<typeof loader>();

  return (
    <AppProvider embedded apiKey={apiKey}>
      <AppNav />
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
