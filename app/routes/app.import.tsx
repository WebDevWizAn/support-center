import { useMemo, useState } from "react";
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
import { useI18n } from "../i18n/use-i18n";
import { listStoreProducts } from "../utils/products.server";
import { loadZendeskHelpCenter } from "../utils/zendesk.server";
import {
  importZendeskHelpCenter,
  previewZendeskImport,
  type ZendeskImportResult,
  type ZendeskPreviewSummary,
} from "../utils/zendesk-import.server";

const DEFAULT_HELP_CENTER_URL = "https://support.lymow.com";
const DEFAULT_LOCALE = "en-us";

type FieldElement = HTMLElement & { value?: string };

function readFieldValue(element: FieldElement | null): string {
  return element?.value ?? "";
}

function zendeskErrorMessage(
  error: unknown,
  t: ReturnType<typeof createTranslator>,
): string {
  const code = error instanceof Error ? error.message : "unknown";

  if (code === "missing_url") return t("zendeskImport.errors.missingUrl");
  if (code === "https_required") return t("zendeskImport.errors.httpsRequired");
  if (code === "invalid_host") return t("zendeskImport.errors.invalidHost");
  if (code === "auth_required") return t("zendeskImport.errors.authRequired");
  if (code === "not_found") return t("zendeskImport.errors.notFound");
  if (code === "rate_limited") return t("zendeskImport.errors.rateLimited");
  if (code.startsWith("unmapped_products:")) {
    return t("zendeskImport.errors.unmappedProducts", {
      products: code.slice("unmapped_products:".length).replaceAll("|", ", "),
    });
  }

  return t("zendeskImport.errors.generic");
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const locale = getSessionLocale(session, request);
  const products = await listStoreProducts(admin);

  return {
    locale,
    products,
    defaultUrl:
      process.env.ZENDESK_HELP_CENTER_URL?.trim() || DEFAULT_HELP_CENTER_URL,
    defaultLocale:
      process.env.ZENDESK_LOCALE?.trim().toLowerCase() || DEFAULT_LOCALE,
    hasEnvToken: Boolean(process.env.ZENDESK_ACCESS_TOKEN?.trim()),
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const locale = getSessionLocale(session, request);
  const t = createTranslator(locale);
  const formData = await request.formData();
  const intent = String(formData.get("intent") ?? "");
  const helpCenterUrl = String(formData.get("helpCenterUrl") ?? "");
  const zendeskLocale = String(formData.get("zendeskLocale") ?? DEFAULT_LOCALE);
  const accessToken =
    String(formData.get("accessToken") ?? "").trim() ||
    process.env.ZENDESK_ACCESS_TOKEN?.trim() ||
    "";

  try {
    const snapshot = await loadZendeskHelpCenter({
      origin: helpCenterUrl,
      locale: zendeskLocale,
      accessToken,
    });

    if (intent === "preview") {
      return {
        ok: true as const,
        intent: "preview" as const,
        preview: previewZendeskImport(snapshot),
      };
    }

    if (intent === "import") {
      const products = await listStoreProducts(admin);
      const rawMap = String(formData.get("productMap") ?? "{}");
      const productMap = JSON.parse(rawMap) as Record<string, string>;
      const result = await importZendeskHelpCenter(
        admin,
        snapshot,
        productMap,
        products,
      );

      return {
        ok: true as const,
        intent: "import" as const,
        preview: previewZendeskImport(snapshot),
        result,
      };
    }

    return { ok: false as const, error: t("messages.unknownAction") };
  } catch (error) {
    return {
      ok: false as const,
      error: zendeskErrorMessage(error, t),
    };
  }
};

function defaultProductMap(
  zendeskProducts: string[],
  storeProducts: Array<{ title: string; handle: string }>,
): Record<string, string> {
  const map: Record<string, string> = {};

  for (const name of zendeskProducts) {
    const needle = name.trim().toLowerCase();
    const match = storeProducts.find(
      (product) =>
        product.title.trim().toLowerCase() === needle ||
        product.handle.toLowerCase() === needle ||
        product.title.trim().toLowerCase().includes(needle) ||
        needle.includes(product.title.trim().toLowerCase()),
    );
    map[name] = match?.handle ?? "";
  }

  return map;
}

export default function ZendeskImportPage() {
  const { products, defaultUrl, defaultLocale, hasEnvToken } =
    useLoaderData<typeof loader>();
  const { t } = useI18n();
  const fetcher = useFetcher<typeof action>();
  const [helpCenterUrl, setHelpCenterUrl] = useState(defaultUrl);
  const [zendeskLocale, setZendeskLocale] = useState(defaultLocale);
  const [accessToken, setAccessToken] = useState("");
  const [productMap, setProductMap] = useState<Record<string, string>>({});

  const busy = fetcher.state !== "idle";
  const data = fetcher.data;
  const preview: ZendeskPreviewSummary | null =
    data && data.ok && "preview" in data ? data.preview : null;
  const result: ZendeskImportResult | null =
    data && data.ok && "result" in data ? data.result ?? null : null;
  const error = data && !data.ok ? data.error : null;

  const mapping = useMemo(() => {
    if (!preview) return productMap;
    const defaults = defaultProductMap(preview.products, products);
    return { ...defaults, ...productMap };
  }, [preview, productMap, products]);

  const submit = (intent: "preview" | "import") => {
    const formData = new FormData();
    formData.set("intent", intent);
    formData.set("helpCenterUrl", helpCenterUrl);
    formData.set("zendeskLocale", zendeskLocale);
    formData.set("accessToken", accessToken);
    formData.set("productMap", JSON.stringify(mapping));
    fetcher.submit(formData, { method: "post" });
  };

  return (
    <s-page heading={t("zendeskImport.title")}>
      <s-section heading={t("zendeskImport.connectionHeading")}>
        <s-stack gap="base">
          <s-paragraph>{t("zendeskImport.connectionBody")}</s-paragraph>
          <s-text-field
            label={t("zendeskImport.urlLabel")}
            value={helpCenterUrl}
            placeholder="https://support.lymow.com"
            onChange={(event) =>
              setHelpCenterUrl(readFieldValue(event.currentTarget as FieldElement))
            }
          ></s-text-field>
          <s-text-field
            label={t("zendeskImport.localeLabel")}
            value={zendeskLocale}
            placeholder="en-us"
            details={t("zendeskImport.localeDetails")}
            onChange={(event) =>
              setZendeskLocale(readFieldValue(event.currentTarget as FieldElement))
            }
          ></s-text-field>
          <s-password-field
            label={t("zendeskImport.tokenLabel")}
            value={accessToken}
            details={
              hasEnvToken
                ? t("zendeskImport.tokenDetailsEnv")
                : t("zendeskImport.tokenDetails")
            }
            autocomplete="off"
            onChange={(event) =>
              setAccessToken(readFieldValue(event.currentTarget as FieldElement))
            }
          ></s-password-field>
          <s-button
            variant="secondary"
            loading={busy && fetcher.formData?.get("intent") === "preview"}
            onClick={() => submit("preview")}
          >
            {t("zendeskImport.preview")}
          </s-button>
        </s-stack>
      </s-section>

      {error ? (
        <s-banner tone="critical" heading={t("zendeskImport.errorHeading")}>
          {error}
        </s-banner>
      ) : null}

      {preview ? (
        <s-section heading={t("zendeskImport.previewHeading")}>
          <s-stack gap="base">
            <s-paragraph>
              {t("zendeskImport.previewSummary", {
                origin: preview.origin,
                locale: preview.locale,
                categories: preview.categoryCount,
                sections: preview.sectionCount,
                articles: preview.articleCount,
              })}
            </s-paragraph>
            <s-unordered-list>
              <s-list-item>
                {t("zendeskImport.countFaq", { count: preview.counts.faq })}
              </s-list-item>
              <s-list-item>
                {t("zendeskImport.countVideos", {
                  count: preview.counts.video_tutorial,
                })}
              </s-list-item>
              <s-list-item>
                {t("zendeskImport.countTroubleshooting", {
                  count: preview.counts.troubleshooting,
                })}
              </s-list-item>
              <s-list-item>
                {t("zendeskImport.countManuals", { count: preview.counts.manual })}
              </s-list-item>
              <s-list-item>
                {t("zendeskImport.countTutorials", {
                  count: preview.counts.tutorial,
                })}
              </s-list-item>
              <s-list-item>
                {t("zendeskImport.countSkipped", { count: preview.skippedCount })}
              </s-list-item>
            </s-unordered-list>

            {preview.products.length > 0 ? (
              <s-stack gap="base">
                <s-paragraph>{t("zendeskImport.mappingBody")}</s-paragraph>
                {preview.products.map((productName) => (
                  <s-select
                    key={productName}
                    label={t("zendeskImport.mappingLabel", { name: productName })}
                    value={mapping[productName] ?? ""}
                    placeholder={t("zendeskImport.mappingPlaceholder")}
                    onChange={(event) => {
                      const nextHandle = readFieldValue(
                        event.currentTarget as FieldElement,
                      );
                      setProductMap((current) => ({
                        ...current,
                        [productName]: nextHandle,
                      }));
                    }}
                  >
                    <s-option value="">{t("zendeskImport.mappingPlaceholder")}</s-option>
                    {products.map((product) => (
                      <s-option key={product.handle} value={product.handle}>
                        {product.title}
                      </s-option>
                    ))}
                  </s-select>
                ))}
              </s-stack>
            ) : null}

            <s-button
              variant="primary"
              loading={busy && fetcher.formData?.get("intent") === "import"}
              onClick={() => submit("import")}
            >
              {t("zendeskImport.import")}
            </s-button>
          </s-stack>
        </s-section>
      ) : null}

      {result ? (
        <s-section heading={t("zendeskImport.resultHeading")}>
          <s-stack gap="base">
            <s-banner
              tone={result.failed > 0 ? "warning" : "success"}
              heading={t("zendeskImport.resultHeading")}
            >
              {t("zendeskImport.resultSummary", {
                created: result.created,
                updated: result.updated,
                skipped: result.skipped,
                failed: result.failed,
                categories: result.categoriesCreated,
              })}
            </s-banner>
            {result.log.filter((item) => item.status === "failed").length > 0 ? (
              <s-unordered-list>
                {result.log
                  .filter((item) => item.status === "failed")
                  .slice(0, 20)
                  .map((item) => (
                    <s-list-item key={`${item.handle}-${item.status}`}>
                      {item.title}: {item.message}
                    </s-list-item>
                  ))}
              </s-unordered-list>
            ) : null}
          </s-stack>
        </s-section>
      ) : null}
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
