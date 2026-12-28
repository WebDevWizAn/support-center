import { useEffect, useMemo, useState } from "react";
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
  type ShopifyCatalogProduct,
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
  const [{ products }, catalog] = await Promise.all([
    loadProductContent(admin, locale),
    listShopifyCatalog(admin),
  ]);

  return { products, catalog, locale };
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
      const catalog = await listShopifyCatalog(admin);
      const result = await importShopifyVariants(admin, catalog, variantIds);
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
  const { products, catalog } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();
  const { t } = useI18n();
  const shopify = useAppBridge();
  const navigate = useNavigate();
  const busy = fetcher.state !== "idle";
  const [query, setQuery] = useState("");
  const [catalogQuery, setCatalogQuery] = useState("");
  const [form, setForm] = useState(emptyForm);
  const [editing, setEditing] = useState(false);
  const [selectedVariants, setSelectedVariants] = useState<string[]>([]);
  const [importOpen, setImportOpen] = useState(false);

  const importedVariantIds = useMemo(
    () =>
      new Set(
        products
          .map((product) => product.shopifyVariantId ?? "")
          .filter(Boolean),
      ),
    [products],
  );

  const visibleProducts = products.filter((product) =>
    productMatchesSearch(product, query),
  );

  const visibleCatalog = catalog.filter((product) => {
    const needle = catalogQuery.trim().toLowerCase();
    if (!needle) return true;
    return (
      product.title.toLowerCase().includes(needle) ||
      product.handle.toLowerCase().includes(needle) ||
      product.variants.some(
        (variant) =>
          variant.title.toLowerCase().includes(needle) ||
          variant.sku.toLowerCase().includes(needle),
      )
    );
  });

  useEffect(() => {
    if (!fetcher.data?.message) return;
    shopify.toast.show(fetcher.data.message, {
      isError: fetcher.data.ok === false,
    });
    if (fetcher.data.ok) {
      setForm(emptyForm());
      setEditing(false);
      setSelectedVariants([]);
      setImportOpen(false);
      shopify.modal.hide("shopify-import-modal");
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

  const toggleVariant = (variantId: string, checked: boolean) => {
    setSelectedVariants((current) => {
      if (checked) return [...new Set([...current, variantId])];
      return current.filter((id) => id !== variantId);
    });
  };

  const toggleProductVariants = (
    product: ShopifyCatalogProduct,
    checked: boolean,
  ) => {
    const ids = product.variants
      .map((variant) => variant.id)
      .filter((id) => !importedVariantIds.has(id));
    setSelectedVariants((current) => {
      if (checked) return [...new Set([...current, ...ids])];
      return current.filter((id) => !ids.includes(id));
    });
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
            commandFor="shopify-import-modal"
            command="--show"
          >
            {t("productAdmin.importOpen")}
          </s-button>
        </s-stack>
      </s-section>

      <s-modal
        id="shopify-import-modal"
        heading={t("productAdmin.importHeading")}
        size="large-100"
        onShow={() => setImportOpen(true)}
        onHide={() => setImportOpen(false)}
      >
        <s-stack gap="base">
          <s-search-field
            label={t("productAdmin.importSearchLabel")}
            labelAccessibilityVisibility="exclusive"
            placeholder={t("productAdmin.importSearchPlaceholder")}
            value={catalogQuery}
            onInput={(event) => {
              setCatalogQuery(
                readFieldValue(event.currentTarget as FieldElement),
              );
            }}
            onChange={(event) => {
              setCatalogQuery(
                readFieldValue(event.currentTarget as FieldElement),
              );
            }}
          ></s-search-field>
          {!importOpen ? null : visibleCatalog.length === 0 ? (
            <s-text tone="neutral">{t("productAdmin.importEmpty")}</s-text>
          ) : (
            visibleCatalog.map((product) => {
              const selectableIds = product.variants
                .map((variant) => variant.id)
                .filter((id) => !importedVariantIds.has(id));
              const allSelected =
                selectableIds.length > 0 &&
                selectableIds.every((id) => selectedVariants.includes(id));

              return (
                <s-box
                  key={product.id}
                  padding="base"
                  background="subdued"
                  border="base"
                  borderRadius="base"
                >
                  <s-stack gap="small">
                    <s-checkbox
                      label={product.title}
                      checked={allSelected}
                      disabled={selectableIds.length === 0}
                      onChange={(event) => {
                        toggleProductVariants(
                          product,
                          Boolean((event.currentTarget as FieldElement).checked),
                        );
                      }}
                    ></s-checkbox>
                    <s-text tone="neutral">{product.handle}</s-text>
                    {product.variants.map((variant) => {
                      const imported = importedVariantIds.has(variant.id);
                      const label = variant.sku
                        ? `${variant.title} · ${variant.sku}`
                        : variant.title;
                      return (
                        <s-checkbox
                          key={variant.id}
                          label={
                            imported
                              ? t("productAdmin.variantImported", { name: label })
                              : label
                          }
                          checked={
                            imported || selectedVariants.includes(variant.id)
                          }
                          disabled={imported}
                          onChange={(event) => {
                            toggleVariant(
                              variant.id,
                              Boolean(
                                (event.currentTarget as FieldElement).checked,
                              ),
                            );
                          }}
                        ></s-checkbox>
                      );
                    })}
                  </s-stack>
                </s-box>
              );
            })
          )}
        </s-stack>
        <s-button
          slot="primary-action"
          variant="primary"
          disabled={busy || selectedVariants.length === 0}
          loading={busy}
          onClick={() => {
            const formData = new FormData();
            formData.set("intent", "import");
            formData.set("variantIds", JSON.stringify(selectedVariants));
            fetcher.submit(formData, { method: "post" });
          }}
        >
          {t("productAdmin.importSelected", {
            count: selectedVariants.length,
          })}
        </s-button>
        <s-button
          slot="secondary-actions"
          variant="secondary"
          commandFor="shopify-import-modal"
          command="--hide"
        >
          {t("contentManager.cancel")}
        </s-button>
      </s-modal>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
