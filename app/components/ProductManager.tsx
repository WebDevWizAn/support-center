import { useEffect, useRef, useState } from "react";
import { useFetcher } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { useI18n } from "../i18n/use-i18n";
import {
  productMatchesSearch,
  getProductNumericId,
  type ManagedProduct,
  type ProductActionResult,
  type StoreProduct,
} from "../utils/products.shared";
import { uploadFileToShopify } from "./rich-text/shopify-media";
import ConfirmDeleteModal from "./ConfirmDeleteModal";
import ProductCardGrid from "./ProductCardGrid";

const PRODUCT_FORM_MODAL_ID = "product-form-modal";
const PRODUCT_DELETE_MODAL_ID = "product-delete-modal";

type FieldElement = HTMLElement & {
  value?: string;
  checked?: boolean;
};

type DropZoneElement = HTMLElement & {
  files?: File[];
  value?: string;
};

function readFieldValue(element: FieldElement | null): string {
  return element?.value ?? "";
}

type PickedVariant = {
  id?: string;
  title?: string;
  displayName?: string;
  sku?: string | null;
  image?: { originalSrc?: string } | null;
  product?: {
    id?: string;
    title?: string;
    handle?: string;
    descriptionHtml?: string;
    hasOnlyDefaultVariant?: boolean;
    images?: Array<{ originalSrc?: string }>;
  };
};

function titleFromPickedVariant(variant: PickedVariant): string {
  const productTitle = variant.product?.title?.trim() ?? "";
  const variantTitle = variant.title?.trim() ?? "";
  const isDefault =
    variant.product?.hasOnlyDefaultVariant ||
    !variantTitle ||
    variantTitle.toLowerCase() === "default title";
  if (isDefault) return productTitle || variant.displayName || variantTitle;
  if (productTitle) return `${productTitle} - ${variantTitle}`;
  return variant.displayName || variantTitle;
}

function imageFromPickedVariant(variant: PickedVariant): string {
  return (
    variant.image?.originalSrc ||
    variant.product?.images?.[0]?.originalSrc ||
    ""
  );
}

function productUrlFromPickedVariant(variant: PickedVariant): string {
  const handle = variant.product?.handle?.trim() ?? "";
  if (!handle) return "";
  const base = `/products/${handle}`;
  const variantId = variant.id ? getProductNumericId(variant.id) : "";
  return variantId ? `${base}?variant=${variantId}` : base;
}

function emptyForm() {
  return {
    id: "",
    title: "",
    imageUrl: "",
    sku: "",
    description: "",
    productUrl: "",
    shopifyProductId: "",
    shopifyVariantId: "",
    shopifyHandle: "",
    source: "",
  };
}

export default function ProductManager({
  products,
  totalEntries,
}: {
  products: ManagedProduct[];
  totalEntries: number;
}) {
  const fetcher = useFetcher<ProductActionResult>();
  const { t } = useI18n();
  const shopify = useAppBridge();
  const busy = fetcher.state !== "idle";
  const [query, setQuery] = useState("");
  const [onlyWithContent, setOnlyWithContent] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [editing, setEditing] = useState(false);
  const [picking, setPicking] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [coverError, setCoverError] = useState("");
  const [formError, setFormError] = useState("");
  const [pendingDelete, setPendingDelete] = useState<StoreProduct | null>(null);
  const keepFormOpen = useRef(false);

  const visibleProducts = products.filter((product) => {
    if (onlyWithContent && product.contentCount <= 0) return false;
    return productMatchesSearch(product, query);
  });

  const resetForm = () => {
    setForm(emptyForm());
    setEditing(false);
    setCoverError("");
    setFormError("");
  };

  const hideFormModal = () => {
    keepFormOpen.current = false;
    void shopify.modal.hide?.(PRODUCT_FORM_MODAL_ID);
  };

  useEffect(() => {
    if (!fetcher.data?.message) return;
    shopify.toast.show(fetcher.data.message, {
      isError: fetcher.data.ok === false,
    });
    if (fetcher.data.ok && (fetcher.data.intent === "create" || fetcher.data.intent === "update")) {
      hideFormModal();
      return;
    }
    if (fetcher.data.ok && fetcher.data.intent === "delete") {
      setPendingDelete(null);
      void shopify.modal.hide?.(PRODUCT_DELETE_MODAL_ID);
      return;
    }
    if (fetcher.data.ok === false && (fetcher.data.intent === "create" || fetcher.data.intent === "update")) {
      setFormError(fetcher.data.message);
    }
  }, [fetcher.data, shopify]);

  const startCreate = () => {
    resetForm();
  };

  const startEdit = (product: StoreProduct) => {
    setEditing(true);
    setCoverError("");
    setFormError("");
    setForm({
      id: product.id,
      title: product.title,
      imageUrl: product.imageUrl ?? "",
      sku: product.sku ?? "",
      description: product.description ?? "",
      productUrl: product.onlineStoreUrl ?? "",
      shopifyProductId: product.shopifyProductId ?? "",
      shopifyVariantId: product.shopifyVariantId ?? "",
      shopifyHandle: product.shopifyHandle ?? "",
      source: product.source ?? "",
    });
  };

  const submitForm = () => {
    const formData = new FormData();
    formData.set("intent", editing ? "update" : "create");
    formData.set("id", form.id);
    formData.set("title", form.title);
    formData.set("imageUrl", form.imageUrl);
    formData.set("sku", form.sku);
    formData.set("description", form.description);
    formData.set("productUrl", form.productUrl);
    formData.set("shopifyProductId", form.shopifyProductId);
    formData.set("shopifyVariantId", form.shopifyVariantId);
    formData.set("shopifyHandle", form.shopifyHandle);
    formData.set("source", form.source);
    setFormError("");
    fetcher.submit(formData, { method: "post" });
  };

  const uploadCover = async (file: File, dropZone: DropZoneElement) => {
    setUploading(true);
    setCoverError("");
    try {
      const imageUrl = await uploadFileToShopify(file);
      setForm((current) => ({ ...current, imageUrl }));
    } catch (reason) {
      setCoverError(
        reason instanceof Error ? reason.message : t("messages.somethingWrong"),
      );
    } finally {
      setUploading(false);
      dropZone.value = "";
    }
  };

  const openShopifyPicker = async () => {
    if (busy || picking || uploading) return;
    keepFormOpen.current = true;
    setPicking(true);
    try {
      await shopify.modal.hide?.(PRODUCT_FORM_MODAL_ID);
      const selected = await shopify.resourcePicker({
        type: "variant",
        action: "select",
        multiple: false,
      });
      const variant = selected?.[0] as PickedVariant | undefined;
      if (variant?.id) {
        setForm((current) => ({
          ...current,
          title: titleFromPickedVariant(variant),
          imageUrl: imageFromPickedVariant(variant),
          sku: variant.sku ?? "",
          description: variant.product?.descriptionHtml ?? "",
          productUrl: productUrlFromPickedVariant(variant),
          shopifyProductId: variant.product?.id ?? "",
          shopifyVariantId: variant.id ?? "",
          shopifyHandle: variant.product?.handle ?? "",
          source: "shopify",
        }));
        setCoverError("");
        setFormError("");
      }
    } catch {
      shopify.toast.show(t("common.productPickerError"), { isError: true });
    } finally {
      setPicking(false);
      await shopify.modal.show?.(PRODUCT_FORM_MODAL_ID);
    }
  };

  return (
    <>
      <s-section heading={t("products.dashboardHeading")}>
        <s-stack gap="base">
          <s-paragraph>{t("products.intro")}</s-paragraph>
          <s-text tone="neutral">
            {t("dashboard.totalEntries", { count: totalEntries })}
          </s-text>
          <s-grid
            gridTemplateColumns="minmax(0, 1fr) auto auto"
            gap="base"
            alignItems="center"
          >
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
            <s-switch
              label={t("products.onlyWithContent")}
              checked={onlyWithContent}
              onChange={(event) => {
                setOnlyWithContent(
                  Boolean((event.currentTarget as FieldElement).checked),
                );
              }}
            ></s-switch>
            <s-button
              variant="primary"
              commandFor={PRODUCT_FORM_MODAL_ID}
              command="--show"
              onClick={startCreate}
            >
              {t("productAdmin.create")}
            </s-button>
          </s-grid>
          {visibleProducts.length === 0 ? (
            <s-text tone="neutral">
              {products.length === 0
                ? t("productAdmin.empty")
                : onlyWithContent && !query.trim()
                  ? t("products.noProductsWithContent")
                  : t("products.noMatches")}
            </s-text>
          ) : (
            <ProductCardGrid
              products={visibleProducts}
              editModalId={PRODUCT_FORM_MODAL_ID}
              deleteModalId={PRODUCT_DELETE_MODAL_ID}
              busy={busy}
              onEdit={startEdit}
              onDelete={setPendingDelete}
            />
          )}
        </s-stack>
      </s-section>

      <s-modal
        id={PRODUCT_FORM_MODAL_ID}
        heading={
          editing ? t("productAdmin.editHeading") : t("productAdmin.createHeading")
        }
        onAfterHide={() => {
          if (keepFormOpen.current) {
            keepFormOpen.current = false;
            return;
          }
          resetForm();
        }}
      >
        <s-stack gap="base">
          {formError ? <s-banner tone="critical">{formError}</s-banner> : null}
          <s-button
            variant="secondary"
            disabled={busy || picking || uploading}
            loading={picking}
            onClick={() => {
              void openShopifyPicker();
            }}
          >
            {t("productAdmin.importOpen")}
          </s-button>
          <s-paragraph tone="neutral">{t("productAdmin.importIntro")}</s-paragraph>
          <s-text-field
            label={t("productAdmin.fields.title")}
            value={form.title}
            required
            onInput={(event) => {
              const title = readFieldValue(event.currentTarget as FieldElement);
              setForm((current) => ({ ...current, title }));
            }}
          ></s-text-field>
          {form.imageUrl ? (
            <s-stack direction="inline" gap="small" alignItems="center">
              <s-thumbnail
                src={form.imageUrl}
                alt={form.title || t("productAdmin.fields.cover")}
                size="large"
              />
              <s-button
                variant="tertiary"
                disabled={busy || uploading}
                onClick={() => {
                  setForm((current) => ({ ...current, imageUrl: "" }));
                  setCoverError("");
                }}
              >
                {t("productAdmin.removeCover")}
              </s-button>
            </s-stack>
          ) : null}
          <s-drop-zone
            label={t("productAdmin.fields.cover")}
            accept="image/*"
            disabled={busy || uploading}
            error={coverError || undefined}
            onChange={(event) => {
              const dropZone = event.currentTarget as DropZoneElement;
              const file = dropZone.files?.[0];
              if (!file) return;
              void uploadCover(file, dropZone);
            }}
            onDropRejected={() => {
              setCoverError(t("productAdmin.coverRejected"));
            }}
          ></s-drop-zone>
          {uploading ? (
            <s-text tone="neutral">{t("productAdmin.uploadingCover")}</s-text>
          ) : null}
        </s-stack>
        <s-button
          slot="primary-action"
          variant="primary"
          disabled={busy || uploading || !form.title.trim()}
          loading={busy}
          onClick={submitForm}
        >
          {editing ? t("common.saveChanges") : t("productAdmin.create")}
        </s-button>
        <s-button
          slot="secondary-actions"
          variant="secondary"
          disabled={busy || uploading}
          commandFor={PRODUCT_FORM_MODAL_ID}
          command="--hide"
        >
          {t("contentManager.cancel")}
        </s-button>
      </s-modal>
      <ConfirmDeleteModal
        id={PRODUCT_DELETE_MODAL_ID}
        heading={t("common.confirmDeleteHeading", {
          name: pendingDelete?.title ?? "",
        })}
        body={t("common.confirmDeleteBody")}
        confirmLabel={t("common.delete")}
        cancelLabel={t("contentManager.cancel")}
        loading={busy}
        onConfirm={() => {
          if (!pendingDelete) return;
          const formData = new FormData();
          formData.set("intent", "delete");
          formData.set("id", pendingDelete.id);
          fetcher.submit(formData, { method: "post" });
        }}
      />
    </>
  );
}
