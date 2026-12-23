import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { useFetcher, useLoaderData, useNavigate } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticateContentShop } from "../utils/content-access.server";
import {
  loadSiteManagementSnapshot,
  setupInstalledReplicaStorefronts,
} from "../utils/sites.server";
import { APP_PROXY_SCOPE } from "../utils/sites.shared";
import { useI18n } from "../i18n/use-i18n";

function hasAppProxyScope(scope: string | undefined): boolean {
  return (scope ?? "")
    .split(",")
    .map((item) => item.trim())
    .includes(APP_PROXY_SCOPE);
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticateContentShop(request);
  return {
    ...(await loadSiteManagementSnapshot(admin, session.shop)),
    proxyReady: hasAppProxyScope(session.scope),
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, session, scopes } = await authenticateContentShop(request);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");

  if (intent === "grant-app-proxy") {
    await scopes.request([APP_PROXY_SCOPE]);
  }

  if (intent === "setup-replicas") {
    const results = await setupInstalledReplicaStorefronts();
    return {
      snapshot: await loadSiteManagementSnapshot(admin, session.shop),
      proxyReady: hasAppProxyScope(session.scope),
      results,
    };
  }

  return {
    snapshot: await loadSiteManagementSnapshot(admin, session.shop),
    proxyReady: hasAppProxyScope(session.scope),
    results: [],
  };
};

function statusTone(
  installed: boolean,
  storefrontStatus: string | null,
): "success" | "warning" | "critical" | "neutral" {
  if (!installed) return "neutral";
  if (storefrontStatus === "ready") return "success";
  if (storefrontStatus === "needs_scopes") return "warning";
  return "critical";
}

export default function SitesPage() {
  const loaderData = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();
  const { t } = useI18n();
  const snapshot = fetcher.data?.snapshot ?? loaderData;
  const proxyReady = fetcher.data?.proxyReady ?? loaderData.proxyReady;
  const busy = fetcher.state !== "idle";
  const navigate = useNavigate();

  return (
    <s-page heading={t("sites.title")} inlineSize="large">
      <s-section heading={t("sites.overviewHeading")}>
        <s-stack gap="base">
          <s-paragraph>{t("sites.intro")}</s-paragraph>
          <s-banner heading={t("sites.consistencyHeading")} tone="info">
            {t("sites.consistencyBody")}
          </s-banner>
          {!proxyReady ? (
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
          <s-stack direction="inline" gap="base">
            <s-badge tone={snapshot.locales.fr ? "success" : "warning"}>
              {snapshot.locales.fr
                ? t("sites.localeReady", { language: "FR" })
                : t("sites.localeMissing", { language: "FR" })}
            </s-badge>
            <s-badge tone={snapshot.locales.de ? "success" : "warning"}>
              {snapshot.locales.de
                ? t("sites.localeReady", { language: "DE" })
                : t("sites.localeMissing", { language: "DE" })}
            </s-badge>
          </s-stack>
          <s-text>
            {t("sites.translationProgress", {
              language: "FR",
              translated: snapshot.translations.fr.translated,
              total: snapshot.translations.fr.total,
            })}
          </s-text>
          <s-text>
            {t("sites.translationProgress", {
              language: "DE",
              translated: snapshot.translations.de.translated,
              total: snapshot.translations.de.total,
            })}
          </s-text>
          <s-button variant="primary" onClick={() => navigate("/app/translations")}>
            {t("translations.open")}
          </s-button>
        </s-stack>
      </s-section>

      <s-section heading={t("sites.tableHeading")} padding="none">
        <s-table>
          <s-table-header-row>
            <s-table-header listSlot="primary">{t("sites.columnSite")}</s-table-header>
            <s-table-header>{t("sites.columnRole")}</s-table-header>
            <s-table-header>{t("sites.columnLanguage")}</s-table-header>
            <s-table-header>{t("sites.columnInstall")}</s-table-header>
            <s-table-header listSlot="secondary">{t("sites.columnStorefront")}</s-table-header>
          </s-table-header-row>
          <s-table-body>
            {snapshot.sites.map((site) => {
              const storefrontStatus = site.storefront?.status ?? null;
              return (
                <s-table-row key={site.id}>
                  <s-table-cell>
                    <s-stack gap="small-200">
                      <s-text>{site.name}</s-text>
                      <s-text tone="neutral">{site.domain}</s-text>
                    </s-stack>
                  </s-table-cell>
                  <s-table-cell>
                    {site.role === "content"
                      ? t("sites.roleContent")
                      : t("sites.roleReplica")}
                  </s-table-cell>
                  <s-table-cell>{site.language.toUpperCase()}</s-table-cell>
                  <s-table-cell>
                    <s-badge tone={site.installed ? "success" : "neutral"}>
                      {site.installed
                        ? t("sites.installed")
                        : t("sites.notInstalled")}
                    </s-badge>
                  </s-table-cell>
                  <s-table-cell>
                    <s-stack gap="small-200">
                      <s-badge
                        tone={statusTone(site.installed, storefrontStatus)}
                      >
                        {!site.installed
                          ? t("sites.storefrontWaiting")
                          : storefrontStatus === "ready"
                            ? t("sites.storefrontReady")
                            : storefrontStatus === "needs_scopes"
                              ? t("sites.storefrontNeedsScopes")
                              : t("sites.storefrontMissing")}
                      </s-badge>
                      {site.storefront?.pageUrl ? (
                        <s-link href={site.storefront.pageUrl} target="_blank">
                          {t("sites.openStorefront")}
                        </s-link>
                      ) : null}
                      {site.error ? (
                        <s-text tone="critical">{site.error}</s-text>
                      ) : null}
                    </s-stack>
                  </s-table-cell>
                </s-table-row>
              );
            })}
          </s-table-body>
        </s-table>
      </s-section>

      <s-section heading={t("sites.actionsHeading")}>
        <s-stack gap="base">
          <s-paragraph>{t("sites.actionsBody")}</s-paragraph>
          <s-button
            variant="primary"
            disabled={busy}
            onClick={() =>
              fetcher.submit({ intent: "setup-replicas" }, { method: "POST" })
            }
          >
            {t("sites.setupReplicas")}
          </s-button>
        </s-stack>
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
