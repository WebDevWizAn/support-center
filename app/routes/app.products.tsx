import { useEffect, useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { useFetcher, useLoaderData, useNavigate } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticateContentShop } from "../utils/content-access.server";
import { getSessionLocale } from "../i18n/index.server";
import { createTranslator } from "../i18n/translator";
import { useI18n } from "../i18n/use-i18n";
import { listShopifyCatalog } from "../utils/products.server";
import {
  productMatchesSearch,
  type StoreProduct,
} from "../utils/products.shared";
import { productContentPath } from "../utils/product-content.shared";
import {
  createSupportProduct,
  deleteSupportProduct,
  importShopifyVariants,
  updateSupportProduct,
} from "../utils/support-products.server";
import { loadProductContent } from "../utils/product-content.server";

type FieldElement = HTMLElement & {
  value?: string;
  checked?: boolean;
};

function readFieldValue(element: FieldElement | null): string {
  return element?.value ?? "";
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticateContentShop(request);
  const locale = getSessionLocale(session, request);
  const { products } = await loadProductContent(admin, locale);

  return { products, locale };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, session } = await authenticateContentShop(request);
  const locale = getSessionLocale(session, request);
  const t = createTranslator(locale);
  const formData = await request.formData();
  const intent = String(formData.get("intent") ?? "");

  try {
    if (intent === "create") {
      await createSupportProduct(admin, formData, t);
      await loadProductContent(admin, locale);
      return { ok: true, message: t("productAdmin.created") };
    }

    if (intent === "update") {
      await updateSupportProduct(admin, formData, t);
      await loadProductContent(admin, locale);
      return { ok: true, message: t("productAdmin.updated") };
    }

    if (intent === "delete") {
      await deleteSupportProduct(admin, formData, t);
      await loadProductContent(admin, locale);
      return { ok: true, message: t("productAdmin.deleted") };
    }

    if (intent === "import") {
      const variantIds = JSON.parse(
        String(formData.get("variantIds") ?? "[]"),
      ) as string[];
      const productIds = JSON.parse(
        String(formData.get("productIds") ?? "[]"),
      ) as string[];
      const catalog = await listShopifyCatalog(admin);
      const selected = new Set(variantIds.filter(Boolean));
      const selectedProducts = new Set(productIds.filter(Boolean));
      for (const product of catalog) {
        if (!selectedProducts.has(product.id)) continue;
        const hasSelectedVariant = product.variants.some((variant) =>
          selected.has(variant.id),
        );
        if (hasSelectedVariant) continue;
        for (const variant of product.variants) {
          selected.add(variant.id);
        }
      }
      const result = await importShopifyVariants(admin, catalog, [...selected]);
      await loadProductContent(admin, locale);
      return {
        ok: true,
        message: t("productAdmin.imported", {
          imported: result.imported,
          skipped: result.skipped,
        }),
      };
    }

    return { ok: false, message: t("messages.unknownAction") };
  } catch (error) {
    const message =
      error instanceof Error && error.message
        ? error.message
        : t("messages.somethingWrong");
    return { ok: false, message };
  }
};

function emptyForm() {
  return {
    id: "",
    title: "",
    handle: "",
    sku: "",
    description: "",
    imageUrl: "",
    productUrl: "",
    published: true,
  };
}

export default function ProductsPage() {
  const { products } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();
  const { t } = useI18n();
  const shopify = useAppBridge();
  const navigate = useNavigate();
  const busy = fetcher.state !== "idle";
  const [query, setQuery] = useState("");
  const [form, setForm] = useState(emptyForm);
  const [editing, setEditing] = useState(false);
  const [picking, setPicking] = useState(false);

  const visibleProducts = products.filter((product) =>
    productMatchesSearch(product, query),
  );

  useEffect(() => {
    if (!fetcher.data?.message) return;
    shopify.toast.show(fetcher.data.message, {
      isError: fetcher.data.ok === false,
    });
    if (fetcher.data.ok) {
      setForm(emptyForm());
      setEditing(false);
    }
  }, [fetcher.data, shopify]);

  const startEdit = (product: StoreProduct) => {
    setEditing(true);
    setForm({
      id: product.id,
      title: product.title,
      handle: product.handle,
      sku: product.sku ?? "",
      description: product.description ?? "",
      imageUrl: product.imageUrl ?? "",
      productUrl: product.onlineStoreUrl ?? "",
      published: product.published !== false,
    });
  };

  const submitForm = () => {
    const formData = new FormData();
    formData.set("intent", editing ? "update" : "create");
    formData.set("id", form.id);
    formData.set("title", form.title);
    formData.set("handle", form.handle);
    formData.set("sku", form.sku);
    formData.set("description", form.description);
    formData.set("imageUrl", form.imageUrl);
    formData.set("productUrl", form.productUrl);
    formData.set("published", form.published ? "true" : "false");
    fetcher.submit(formData, { method: "post" });
  };

  const openShopifyPicker = async () => {
    if (busy || picking) return;
    setPicking(true);
    try {
      const selected = await shopify.resourcePicker({
        type: "product",
        action: "add",
        multiple: true,
        filter: { variants: true },
      });
      if (!selected) return;

      const productIds = selected
        .map((product) => product.id)
        .filter((id): id is string => Boolean(id));
      const variantIds = selected.flatMap((product) =>
        (product.variants ?? [])
          .map((variant) => variant.id)
          .filter((id): id is string => Boolean(id)),
      );
      if (productIds.length === 0 && variantIds.length === 0) return;

      const formData = new FormData();
      formData.set("intent", "import");
      formData.set("variantIds", JSON.stringify(variantIds));
      formData.set("productIds", JSON.stringify(productIds));
      fetcher.submit(formData, { method: "post" });
    } catch {
      shopify.toast.show(t("common.productPickerError"), { isError: true });
    } finally {
      setPicking(false);
    }
  };

  return (
    <s-page heading={t("productAdmin.title")} inlineSize="large">
      <s-button slot="primary-action" href="/app">
        {t("productAdmin.backToDashboard")}
      </s-button>

      <s-section heading={t("productAdmin.listHeading")}>
        <s-stack gap="base">
          <s-paragraph>{t("productAdmin.intro")}</s-paragraph>
          <s-search-field
            label={t("products.searchLabel")}
            labelAccessibilityVisibility="exclusive"
            placeholder={t("productAdmin.searchPlaceholder")}
            value={query}
            onInput={(event) => {
              setQuery(readFieldValue(event.currentTarget as FieldElement));
            }}
            onChange={(event) => {
              setQuery(readFieldValue(event.currentTarget as FieldElement));
            }}
          ></s-search-field>
          {visibleProducts.length === 0 ? (
            <s-text tone="neutral">
              {products.length === 0
                ? t("productAdmin.empty")
                : t("products.noMatches")}
            </s-text>
          ) : (
            <s-table variant="auto">
              <s-table-header-row>
                <s-table-header listSlot="primary">
                  {t("productAdmin.fields.title")}
                </s-table-header>
                <s-table-header>{t("productAdmin.fields.sku")}</s-table-header>
                <s-table-header>{t("productAdmin.fields.source")}</s-table-header>
                <s-table-header>{t("fields.published.label")}</s-table-header>
                <s-table-header>{t("contentManager.actions")}</s-table-header>
              </s-table-header-row>
              <s-table-body>
                {visibleProducts.map((product) => (
                  <s-table-row key={product.id}>
                    <s-table-cell>
                      <s-stack gap="small">
                        <s-text type="strong">{product.title}</s-text>
                        <s-text tone="neutral">{product.handle}</s-text>
                      </s-stack>
                    </s-table-cell>
                    <s-table-cell>{product.sku || "—"}</s-table-cell>
                    <s-table-cell>
                      {product.source === "shopify"
                        ? t("productAdmin.sourceShopify")
                        : t("productAdmin.sourceManual")}
                    </s-table-cell>
                    <s-table-cell>
                      {product.published === false
                        ? t("common.draft")
                        : t("common.published")}
                    </s-table-cell>
                    <s-table-cell>
                      <s-stack direction="inline" gap="small">
                        <s-button
                          variant="tertiary"
                          onClick={() => navigate(productContentPath(product.handle))}
                        >
                          {t("products.contentDetail")}
                        </s-button>
                        <s-button
                          variant="tertiary"
                          onClick={() => startEdit(product)}
                        >
                          {t("common.edit")}
                        </s-button>
                        <s-button
                          variant="tertiary"
                          tone="critical"
                          disabled={busy}
                          onClick={() => {
                            const formData = new FormData();
                            formData.set("intent", "delete");
                            formData.set("id", product.id);
                            fetcher.submit(formData, { method: "post" });
                          }}
                        >
                          {t("common.delete")}
                        </s-button>
                      </s-stack>
                    </s-table-cell>
                  </s-table-row>
                ))}
              </s-table-body>
            </s-table>
          )}
        </s-stack>
      </s-section>

      <s-section
        heading={
          editing ? t("productAdmin.editHeading") : t("productAdmin.createHeading")
        }
      >
        <s-stack gap="base">
          <s-text-field
            label={t("productAdmin.fields.title")}
            value={form.title}
            required
            onInput={(event) => {
              const title = readFieldValue(event.currentTarget as FieldElement);
              setForm((current) => ({ ...current, title }));
            }}
          ></s-text-field>
          <s-text-field
            label={t("productAdmin.fields.handle")}
            value={form.handle}
            disabled={editing}
            placeholder={t("productAdmin.handlePlaceholder")}
            onInput={(event) => {
              const handle = readFieldValue(event.currentTarget as FieldElement);
              setForm((current) => ({ ...current, handle }));
            }}
          ></s-text-field>
          <s-text-field
            label={t("productAdmin.fields.sku")}
            value={form.sku}
            onInput={(event) => {
              const sku = readFieldValue(event.currentTarget as FieldElement);
              setForm((current) => ({ ...current, sku }));
            }}
          ></s-text-field>
          <s-text-area
            label={t("productAdmin.fields.description")}
            value={form.description}
            rows={4}
            onInput={(event) => {
              const description = readFieldValue(
                event.currentTarget as FieldElement,
              );
              setForm((current) => ({ ...current, description }));
            }}
          ></s-text-area>
          <s-text-field
            label={t("productAdmin.fields.imageUrl")}
            value={form.imageUrl}
            onInput={(event) => {
              const imageUrl = readFieldValue(event.currentTarget as FieldElement);
              setForm((current) => ({ ...current, imageUrl }));
            }}
          ></s-text-field>
          <s-text-field
            label={t("productAdmin.fields.productUrl")}
            value={form.productUrl}
            onInput={(event) => {
              const productUrl = readFieldValue(
                event.currentTarget as FieldElement,
              );
              setForm((current) => ({ ...current, productUrl }));
            }}
          ></s-text-field>
          <s-switch
            label={t("fields.published.label")}
            checked={form.published}
            onChange={(event) => {
              setForm((current) => ({
                ...current,
                published: Boolean((event.currentTarget as FieldElement).checked),
              }));
            }}
          ></s-switch>
          <s-stack direction="inline" gap="small">
            <s-button
              variant="primary"
              disabled={busy || !form.title.trim()}
              onClick={submitForm}
            >
              {editing ? t("common.saveChanges") : t("productAdmin.create")}
            </s-button>
            {editing ? (
              <s-button
                variant="secondary"
                onClick={() => {
                  setEditing(false);
                  setForm(emptyForm());
                }}
              >
                {t("contentManager.cancel")}
              </s-button>
            ) : null}
          </s-stack>
        </s-stack>
      </s-section>

      <s-section heading={t("productAdmin.importHeading")}>
        <s-stack gap="base">
          <s-paragraph>{t("productAdmin.importIntro")}</s-paragraph>
          <s-button
            variant="primary"
            disabled={busy || picking}
            loading={busy || picking}
            onClick={() => {
              void openShopifyPicker();
            }}
          >
            {t("productAdmin.importOpen")}
          </s-button>
        </s-stack>
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
