import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import { getSessionLocale } from "../i18n/index.server";
import {
  DASHBOARD_CONTENT_TYPE_KEYS,
  getLocalizedContentType,
} from "../models/content-types";
import { countMetaobjectsByType } from "../utils/metaobjects.server";
import { useI18n } from "../i18n/use-i18n";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const locale = getSessionLocale(session, request);

  const counts = await Promise.all(
    DASHBOARD_CONTENT_TYPE_KEYS.map(async (key) => {
      const config = getLocalizedContentType(key, locale);
      return {
        key,
        heading: config.heading,
        routePath: config.routePath,
        count: await countMetaobjectsByType(admin, config),
      };
    }),
  );

  const totalEntries = counts.reduce((sum, item) => sum + item.count, 0);

  return { counts, totalEntries, locale };
};

export default function Dashboard() {
  const { counts, totalEntries } = useLoaderData<typeof loader>();
  const { t } = useI18n();

  return (
    <s-page heading={t("dashboard.title")}>
      <s-section heading={t("dashboard.welcomeHeading")}>
        <s-paragraph>{t("dashboard.welcomeBody")}</s-paragraph>
      </s-section>

      <s-section heading={t("dashboard.overviewHeading")}>
        <s-stack gap="base">
          <s-box
            padding="base"
            borderWidth="base"
            borderColor="base"
            borderRadius="base"
          >
            <s-text>{t("dashboard.totalEntries", { count: totalEntries })}</s-text>
          </s-box>

          {counts.map((item) => (
            <s-box
              key={item.key}
              padding="base"
              borderWidth="base"
              borderColor="base"
              borderRadius="base"
            >
              <s-stack direction="inline" gap="base">
                <s-heading>{item.heading}</s-heading>
                <s-badge>{t("dashboard.entries", { count: item.count })}</s-badge>
                <s-link href={item.routePath}>{t("dashboard.manage")}</s-link>
              </s-stack>
            </s-box>
          ))}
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

      <s-box slot="aside">
        <s-section heading={t("dashboard.quickLinks")}>
          <s-unordered-list>
            {counts.map((item) => (
              <s-list-item key={item.key}>
                <s-link href={item.routePath}>{item.heading}</s-link>
              </s-list-item>
            ))}
          </s-unordered-list>
        </s-section>
      </s-box>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
