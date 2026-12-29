import { useEffect, useRef, useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import {
  useFetcher,
  useLoaderData,
  useNavigate,
  useRevalidator,
} from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { getSessionLocale } from "../i18n/index.server";
import { createTranslator } from "../i18n/translator";
import { authenticateContentShop } from "../utils/content-access.server";
import { STOREFRONT_SETUP_SCOPES } from "../utils/help-center-storefront.server";
import {
  installSitePage,
  loadSiteManagementSnapshot,
  setupInstalledReplicaStorefronts,
} from "../utils/sites.server";
import { APP_PROXY_SCOPE, normalizeShopDomain } from "../utils/sites.shared";
import { useI18n } from "../i18n/use-i18n";
import InstallAppModal, {
  INSTALL_APP_MODAL_ID,
} from "../components/InstallAppModal";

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
    clientId: process.env.SHOPIFY_API_KEY ?? "",
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, session, scopes } = await authenticateContentShop(request);
  const t = createTranslator(getSessionLocale(session, request));
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");

  if (intent === "grant-app-proxy") {
    await scopes.request([APP_PROXY_SCOPE]);
    return { ok: true, message: "" };
  }

  if (intent === "install-page") {
    const result = await installSitePage(
      String(form.get("siteId") ?? ""),
      admin,
      session.shop,
    );
    if (result.outcome === "unknown_site") {
      return { ok: false, message: t("sites.unknownSite") };
    }
    const site = result.site.name;
    if (result.outcome === "ready") {
      return { ok: true, message: t("sites.pageInstalled", { site }) };
    }
    if (result.outcome === "not_installed") {
      return { ok: false, message: t("sites.pageNeedsApp", { site }) };
    }
    if (result.outcome === "needs_scopes") {
      if (result.site.shop === normalizeShopDomain(session.shop)) {
        await scopes.request([...STOREFRONT_SETUP_SCOPES]);
      }
      return { ok: false, message: t("sites.pageNeedsScopes", { site }) };
    }
    return {
      ok: false,
      message: t("sites.pageInstallFailed", { site, message: result.error }),
    };
  }

  if (intent === "setup-replicas") {
    const results = await setupInstalledReplicaStorefronts();
    if (results.length === 0) {
      return { ok: false, message: t("sites.noInstalledReplicas") };
    }
    const failed = results.filter((result) => result.status !== "ready").length;
    if (failed > 0) {
      return {
        ok: false,
        message: t("sites.replicasInstallFailed", { count: failed }),
      };
    }
    return {
      ok: true,
      message: t("sites.replicasInstalled", { count: results.length }),
    };
  }

  return { ok: false, message: t("messages.unknownAction") };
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
  const snapshot = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();
  const revalidator = useRevalidator();
  const shopify = useAppBridge();
  const { t } = useI18n();
  const proxyReady = snapshot.proxyReady;
  const busy = fetcher.state !== "idle";
  const navigate = useNavigate();
  const awaitingInstall = useRef(false);
  const [installSite, setInstallSite] = useState("");
  const pendingIntent = busy ? String(fetcher.formData?.get("intent") ?? "") : "";
  const pendingSiteId = busy ? String(fetcher.formData?.get("siteId") ?? "") : "";

  useEffect(() => {
    if (!fetcher.data?.message) return;
    shopify.toast.show(fetcher.data.message, {
      isError: fetcher.data.ok === false,
    });
  }, [fetcher.data, shopify]);

  const { revalidate } = revalidator;
  useEffect(() => {
    const refreshAfterInstall = () => {
      if (!awaitingInstall.current || document.visibilityState !== "visible") {
        return;
      }
      awaitingInstall.current = false;
      void revalidate();
    };
    window.addEventListener("focus", refreshAfterInstall);
    document.addEventListener("visibilitychange", refreshAfterInstall);
    return () => {
      window.removeEventListener("focus", refreshAfterInstall);
      document.removeEventListener("visibilitychange", refreshAfterInstall);
    };
  }, [revalidate]);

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
        <s-box padding="base">
          <s-stack
            direction="inline"
            gap="base"
            alignItems="center"
            justifyContent="space-between"
          >
            <s-text tone="neutral">{t("sites.installHint")}</s-text>
            <s-button
              variant="secondary"
              loading={revalidator.state === "loading"}
              disabled={busy || revalidator.state === "loading"}
              onClick={() => void revalidate()}
            >
              {t("sites.refresh")}
            </s-button>
          </s-stack>
        </s-box>
        <s-table>
          <s-table-header-row>
            <s-table-header listSlot="primary">{t("sites.columnSite")}</s-table-header>
            <s-table-header>{t("sites.columnRole")}</s-table-header>
            <s-table-header>{t("sites.columnLanguage")}</s-table-header>
            <s-table-header>{t("sites.columnInstall")}</s-table-header>
            <s-table-header listSlot="secondary">{t("sites.columnStorefront")}</s-table-header>
            <s-table-header>{t("sites.columnActions")}</s-table-header>
          </s-table-header-row>
          <s-table-body>
            {snapshot.sites.map((site) => {
              const storefrontStatus = site.storefront?.status ?? null;
              const canReauthorize =
                site.installed &&
                Boolean(site.appUrl) &&
                (storefrontStatus === null || storefrontStatus === "needs_scopes");
              const installingPage =
                pendingIntent === "install-page" && pendingSiteId === site.id;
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
                  <s-table-cell>
                    <s-stack direction="inline" gap="small-200" alignItems="center">
                      {site.installed ? (
                        <s-button
                          variant="secondary"
                          href={canReauthorize ? site.appUrl : undefined}
                          target="_blank"
                          disabled={!canReauthorize}
                          onClick={() => {
                            if (canReauthorize) awaitingInstall.current = true;
                          }}
                        >
                          {canReauthorize
                            ? t("sites.reauthorizeApp")
                            : t("sites.installApp")}
                        </s-button>
                      ) : (
                        <s-button
                          variant="secondary"
                          commandFor={INSTALL_APP_MODAL_ID}
                          command="--show"
                          onClick={() => setInstallSite(site.name)}
                        >
                          {t("sites.installApp")}
                        </s-button>
                      )}
                      <s-button
                        variant="secondary"
                        loading={installingPage}
                        disabled={!site.installed || busy}
                        onClick={() =>
                          fetcher.submit(
                            { intent: "install-page", siteId: site.id },
                            { method: "POST" },
                          )
                        }
                      >
                        {t("sites.installPage")}
                      </s-button>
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
            loading={pendingIntent === "setup-replicas"}
            disabled={busy}
            onClick={() =>
              fetcher.submit({ intent: "setup-replicas" }, { method: "POST" })
            }
          >
            {t("sites.setupReplicas")}
          </s-button>
        </s-stack>
      </s-section>
      <InstallAppModal
        siteName={installSite}
        clientId={snapshot.clientId}
        onOpen={() => {
          awaitingInstall.current = true;
        }}
      />
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
