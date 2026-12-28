import { useEffect, useMemo, useRef, useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { redirect, useFetcher, useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import { isContentShop } from "../utils/sites.shared";
import { getSessionLocale } from "../i18n/index.server";
import { createTranslator } from "../i18n/translator";
import { useI18n } from "../i18n/use-i18n";
import ProductMappingField from "../components/ProductMappingField";
import { listSupportProducts } from "../utils/support-products.server";
import { loadProductContent } from "../utils/product-content.server";
import { loadZendeskHelpCenter } from "../utils/zendesk.server";
import {
  importZendeskHelpCenterBatch,
  previewZendeskImport,
  ZENDESK_IMPORT_BATCH_SIZE,
  type ZendeskImportBatchResult,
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
  if (!isContentShop(session.shop)) {
    throw redirect("/app");
  }
  const locale = getSessionLocale(session, request);
  const products = await listSupportProducts(admin);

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
  if (!isContentShop(session.shop)) {
    throw redirect("/app");
  }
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
      const products = await listSupportProducts(admin);
      const rawMap = String(formData.get("productMap") ?? "{}");
      const productMap = JSON.parse(rawMap) as Record<string, string>;
      const offset = Number(formData.get("offset") ?? "0");
      const batch = await importZendeskHelpCenterBatch(
        admin,
        snapshot,
        productMap,
        products,
        Number.isFinite(offset) ? offset : 0,
        ZENDESK_IMPORT_BATCH_SIZE,
      );

      if (batch.done) {
        await loadProductContent(admin, locale);
      }

      return {
        ok: true as const,
        intent: "import" as const,
        preview: previewZendeskImport(snapshot),
        batch,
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

function emptyImportResult(): ZendeskImportResult {
  return {
    created: 0,
    updated: 0,
    skipped: 0,
    failed: 0,
    categoriesCreated: 0,
    log: [],
  };
}

function mergeImportResult(
  current: ZendeskImportResult,
  batch: ZendeskImportBatchResult,
): ZendeskImportResult {
  return {
    created: current.created + batch.result.created,
    updated: current.updated + batch.result.updated,
    skipped: current.skipped + batch.result.skipped,
    failed: current.failed + batch.result.failed,
    categoriesCreated: current.categoriesCreated + batch.result.categoriesCreated,
    log: [...current.log, ...batch.result.log],
  };
}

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
  const previewFetcher = useFetcher<typeof action>();
  const importFetcher = useFetcher<typeof action>();
  const [helpCenterUrl, setHelpCenterUrl] = useState(defaultUrl);
  const [zendeskLocale, setZendeskLocale] = useState(defaultLocale);
  const [accessToken, setAccessToken] = useState("");
  const [productMap, setProductMap] = useState<Record<string, string>>({});
  const [importOffset, setImportOffset] = useState<number | null>(null);
  const [importProgress, setImportProgress] = useState({ done: 0, total: 0 });
  const [result, setResult] = useState<ZendeskImportResult | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const submittedOffset = useRef<number | null>(null);
  const aggregateResult = useRef<ZendeskImportResult>(emptyImportResult());

  const previewBusy = previewFetcher.state !== "idle";
  const importing = importOffset !== null;
  const previewData = previewFetcher.data;
  const preview: ZendeskPreviewSummary | null =
    previewData && previewData.ok && "preview" in previewData
      ? previewData.preview
      : null;
  const error =
    importError ??
    (previewData && !previewData.ok ? previewData.error : null);

  const mapping = useMemo(() => {
    if (!preview) return productMap;
    const defaults = defaultProductMap(preview.products, products);
    return { ...defaults, ...productMap };
  }, [preview, productMap, products]);

  const buildFormData = (intent: "preview" | "import", offset = 0) => {
    const formData = new FormData();
    formData.set("intent", intent);
    formData.set("helpCenterUrl", helpCenterUrl);
    formData.set("zendeskLocale", zendeskLocale);
    formData.set("accessToken", accessToken);
    formData.set("productMap", JSON.stringify(mapping));
    formData.set("offset", String(offset));
    return formData;
  };

  const submitPreview = () => {
    previewFetcher.submit(buildFormData("preview"), { method: "post" });
  };

  const startImport = () => {
    aggregateResult.current = emptyImportResult();
    submittedOffset.current = null;
    setResult(null);
    setImportError(null);
    setImportProgress({ done: 0, total: 0 });
    setImportOffset(0);
  };

  useEffect(() => {
    if (importOffset === null || importFetcher.state !== "idle") return;

    const data = importFetcher.data;
    if (
      data &&
      submittedOffset.current === importOffset &&
      data.ok &&
      data.intent === "import"
    ) {
      const merged = mergeImportResult(aggregateResult.current, data.batch);
      aggregateResult.current = merged;
      submittedOffset.current = null;
      setImportProgress({
        done: data.batch.nextOffset,
        total: data.batch.total,
      });

      if (data.batch.done) {
        setResult(merged);
        setImportOffset(null);
        return;
      }

      setImportOffset(data.batch.nextOffset);
      return;
    }

    if (data && submittedOffset.current === importOffset && !data.ok) {
      submittedOffset.current = null;
      setImportError(data.error);
      setImportOffset(null);
      return;
    }

    if (submittedOffset.current === importOffset) return;

    submittedOffset.current = importOffset;
    importFetcher.submit(buildFormData("import", importOffset), {
      method: "post",
    });
  }, [
    importOffset,
    importFetcher,
    importFetcher.state,
    importFetcher.data,
    helpCenterUrl,
    zendeskLocale,
    accessToken,
    mapping,
  ]);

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
            loading={previewBusy}
            disabled={importing}
            onClick={() => submitPreview()}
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
                  <ProductMappingField
                    key={productName}
                    productName={productName}
                    products={products}
                    value={mapping[productName] ?? ""}
                    onChange={(nextHandle) => {
                      setProductMap((current) => ({
                        ...current,
                        [productName]: nextHandle,
                      }));
                    }}
                  />
                ))}
              </s-stack>
            ) : null}

            {importing ? (
              <s-paragraph>
                {t("zendeskImport.importProgress", {
                  done: importProgress.done,
                  total: importProgress.total || preview.articleCount,
                })}
              </s-paragraph>
            ) : null}
            <s-button
              variant="primary"
              loading={importing}
              disabled={importing}
              onClick={() => startImport()}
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
                      {item.title}:{" "}
                      {item.message === "image_upload_failed" ||
                      item.message === "image_upload_timeout"
                        ? t("zendeskImport.errors.imageUploadFailed")
                        : item.message}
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
