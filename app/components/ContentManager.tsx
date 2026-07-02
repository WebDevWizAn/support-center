import { useEffect, useMemo, useState } from "react";
import { useFetcher } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import type { ContentTypeConfig, FieldConfig } from "../models/content-types.server";
import type { MetaobjectEntry } from "../utils/metaobjects.server";
import type { StoreProduct } from "../utils/products.shared";
import {
  formatProductHandles,
  getProductTitles,
  getSelectedProductLabels,
  getSelectionIdsFromHandles,
  parseProductHandles,
} from "../utils/products.shared";
import { richTextToPlainText } from "../utils/rich-text.shared";
import { useI18n } from "../i18n/use-i18n";

interface ContentManagerProps {
  config: ContentTypeConfig;
  entries: MetaobjectEntry[];
  products: StoreProduct[];
}

type FieldValues = Record<string, string>;

type FieldElement = HTMLElement & {
  value?: string;
  checked?: boolean;
};

function readFieldValue(element: FieldElement | null): string {
  return element?.value ?? "";
}

function emptyValues(config: ContentTypeConfig): FieldValues {
  const values: FieldValues = {};

  for (const field of config.fields) {
    values[field.key] = field.inputType === "boolean" ? "true" : "";
  }

  return values;
}

function valuesFromEntry(
  config: ContentTypeConfig,
  entry: MetaobjectEntry,
): FieldValues {
  const values = emptyValues(config);

  for (const field of config.fields) {
    const rawValue = entry.fields[field.key] ?? values[field.key];
    values[field.key] =
      field.inputType === "richtext"
        ? richTextToPlainText(rawValue)
        : rawValue;
  }

  return values;
}

function getListLabel(entry: MetaobjectEntry, config: ContentTypeConfig): string {
  return entry.fields[config.listField] || entry.handle;
}

function isPublished(entry: MetaobjectEntry): boolean {
  return entry.fields.published === "true";
}

function appendFieldValues(
  formData: FormData,
  config: ContentTypeConfig,
  values: FieldValues,
) {
  for (const field of config.fields) {
    if (field.inputType === "boolean") {
      formData.set(field.key, values[field.key] === "true" ? "on" : "off");
      continue;
    }

    formData.set(field.key, values[field.key] ?? "");
  }
}

type PickedProduct = {
  id: string;
  handle?: string;
  title?: string;
};

type AppBridgeWithResourcePicker = ReturnType<typeof useAppBridge> & {
  resourcePicker: (options: {
    type: "product";
    multiple: boolean;
    action: "select";
    selectionIds?: Array<{ id: string }>;
  }) => Promise<PickedProduct[] | undefined>;
};

function ProductSelectField({
  field,
  value,
  products,
  onChange,
}: {
  field: FieldConfig;
  value: string;
  products: StoreProduct[];
  onChange: (key: string, value: string) => void;
}) {
  const { t } = useI18n();
  const shopify = useAppBridge() as AppBridgeWithResourcePicker;
  const selectedProducts = getSelectedProductLabels(value, products);

  const openPicker = async () => {
    try {
      const selected = await shopify.resourcePicker({
        type: "product",
        multiple: true,
        action: "select",
        selectionIds: getSelectionIdsFromHandles(
          parseProductHandles(value),
          products,
        ),
      });

      if (!selected) return;

      const handles = selected
        .map((product) => product.handle)
        .filter((handle): handle is string => Boolean(handle));

      onChange(field.key, formatProductHandles(handles));
    } catch {
      shopify.toast.show(t("common.productPickerError"), { isError: true });
    }
  };

  return (
    <s-stack gap="small">
      <s-text type="strong">{field.label}</s-text>
      <s-button variant="secondary" onClick={openPicker}>
        {selectedProducts.length > 0
          ? t("common.changeProducts")
          : t("common.selectProducts")}
      </s-button>
      {selectedProducts.length === 0 ? (
        <s-text tone="neutral">{t("common.noProducts")}</s-text>
      ) : (
        <s-stack gap="small">
          <s-text tone="neutral">
            {t("common.productsSelected", { count: selectedProducts.length })}
          </s-text>
          <s-stack direction="inline" gap="small">
            {selectedProducts.map((product) => (
              <s-badge key={product.handle}>{product.title}</s-badge>
            ))}
          </s-stack>
        </s-stack>
      )}
      <s-text tone="neutral">{t("common.productsHint")}</s-text>
    </s-stack>
  );
}

function WebComponentField({
  field,
  value,
  onChange,
}: {
  field: FieldConfig;
  value: string;
  onChange: (key: string, value: string) => void;
}) {
  if (field.inputType === "boolean") {
    return (
      <s-checkbox
        label={field.label}
        checked={value === "true"}
        onChange={(event) => {
          const target = event.currentTarget as FieldElement;
          onChange(field.key, target.checked ? "true" : "false");
        }}
      />
    );
  }

  if (field.inputType === "textarea" || field.inputType === "richtext") {
    return (
      <s-text-area
        label={field.label}
        value={value}
        placeholder={field.placeholder}
        required={field.required}
        rows={field.inputType === "richtext" ? 8 : 4}
        onInput={(event) => {
          onChange(field.key, readFieldValue(event.currentTarget as FieldElement));
        }}
      />
    );
  }

  if (field.inputType === "number") {
    return (
      <s-number-field
        label={field.label}
        value={value}
        placeholder={field.placeholder}
        required={field.required}
        onInput={(event) => {
          onChange(field.key, readFieldValue(event.currentTarget as FieldElement));
        }}
      />
    );
  }

  return (
    <s-text-field
      label={field.label}
      value={value}
      placeholder={field.placeholder}
      required={field.required}
      onInput={(event) => {
        onChange(field.key, readFieldValue(event.currentTarget as FieldElement));
      }}
    />
  );
}

function ContentField({
  field,
  value,
  products,
  onChange,
}: {
  field: FieldConfig;
  value: string;
  products: StoreProduct[];
  onChange: (key: string, value: string) => void;
}) {
  if (field.inputType === "products") {
    return (
      <ProductSelectField
        field={field}
        value={value}
        products={products}
        onChange={onChange}
      />
    );
  }

  return <WebComponentField field={field} value={value} onChange={onChange} />;
}

export default function ContentManager({
  config,
  entries,
  products,
}: ContentManagerProps) {
  const { t } = useI18n();
  const shopify = useAppBridge();
  const fetcher = useFetcher<{ ok?: boolean; message?: string }>();
  const [createValues, setCreateValues] = useState<FieldValues>(() =>
    emptyValues(config),
  );
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValues, setEditValues] = useState<FieldValues>(() =>
    emptyValues(config),
  );

  const isSubmitting = fetcher.state !== "idle";
  const editingEntry = useMemo(
    () => entries.find((entry) => entry.id === editingId) ?? null,
    [entries, editingId],
  );

  useEffect(() => {
    setCreateValues(emptyValues(config));
    setEditValues(emptyValues(config));
    setEditingId(null);
  }, [config.key]);

  useEffect(() => {
    if (editingEntry) {
      setEditValues(valuesFromEntry(config, editingEntry));
    }
  }, [config, editingEntry]);

  useEffect(() => {
    if (fetcher.data?.message) {
      shopify.toast.show(fetcher.data.message, {
        isError: fetcher.data.ok === false,
      });

      if (fetcher.data.ok) {
        setCreateValues(emptyValues(config));
        setEditingId(null);
      }
    }
  }, [fetcher.data, shopify, config]);

  const updateCreateValue = (key: string, value: string) => {
    setCreateValues((current) => ({ ...current, [key]: value }));
  };

  const updateEditValue = (key: string, value: string) => {
    setEditValues((current) => ({ ...current, [key]: value }));
  };

  const submitCreate = () => {
    const formData = new FormData();
    formData.set("intent", "create");
    appendFieldValues(formData, config, createValues);
    fetcher.submit(formData, { method: "post" });
  };

  const submitUpdate = (id: string) => {
    const formData = new FormData();
    formData.set("intent", "update");
    formData.set("id", id);
    appendFieldValues(formData, config, editValues);
    fetcher.submit(formData, { method: "post" });
  };

  const submitDelete = (id: string) => {
    const formData = new FormData();
    formData.set("intent", "delete");
    formData.set("id", id);
    fetcher.submit(formData, { method: "post" });
  };

  return (
    <s-page heading={config.heading}>
      <s-link slot="breadcrumb-actions" href="/app">
        {t("common.helpCenter")}
      </s-link>

      <s-section heading={t("common.create", { name: config.singularName })}>
        <s-stack gap="base">
          <s-paragraph>{config.description}</s-paragraph>
          {config.fields.map((field) => (
                <ContentField
                  key={field.key}
                  field={field}
                  value={createValues[field.key] ?? ""}
                  products={products}
                  onChange={updateCreateValue}
                />
          ))}
          <s-button
            variant="primary"
            onClick={submitCreate}
            disabled={isSubmitting}
          >
            {t("common.add", { name: config.singularName })}
          </s-button>
        </s-stack>
      </s-section>

      <s-section heading={t("common.all", { name: config.heading })}>
        {entries.length === 0 ? (
          <s-text tone="neutral">{t("common.noEntries")}</s-text>
        ) : (
          <s-stack gap="base">
            {entries.map((entry) => (
              <s-box
                key={entry.id}
                padding="base"
                borderWidth="base"
                borderColor="base"
                borderRadius="base"
              >
                <s-stack gap="base">
                  <s-stack direction="inline" gap="small">
                    <s-heading>{getListLabel(entry, config)}</s-heading>
                    <s-badge tone={isPublished(entry) ? "success" : "warning"}>
                      {isPublished(entry)
                        ? t("common.published")
                        : t("common.draft")}
                    </s-badge>
                    {entry.fields.category ? (
                      <s-badge>{entry.fields.category}</s-badge>
                    ) : null}
                    {getProductTitles(
                      entry.fields.product_model ?? "",
                      products,
                    ).map((title) => (
                      <s-badge key={`${entry.id}-${title}`}>{title}</s-badge>
                    ))}
                  </s-stack>

                  {entry.fields.description ? (
                    <s-text>{entry.fields.description}</s-text>
                  ) : null}

                  <s-stack direction="inline" gap="small">
                    <s-button
                      variant="tertiary"
                      onClick={() =>
                        setEditingId(editingId === entry.id ? null : entry.id)
                      }
                    >
                      {editingId === entry.id
                        ? t("common.cancelEdit")
                        : t("common.edit")}
                    </s-button>
                    <s-button
                      variant="tertiary"
                      tone="critical"
                      onClick={() => submitDelete(entry.id)}
                      disabled={isSubmitting}
                    >
                      {t("common.delete")}
                    </s-button>
                  </s-stack>

                  {editingEntry?.id === entry.id ? (
                    <s-stack gap="base">
                      {config.fields.map((field) => (
                                <ContentField
                                  key={`${entry.id}-${field.key}`}
                                  field={field}
                                  value={editValues[field.key] ?? ""}
                                  products={products}
                                  onChange={updateEditValue}
                                />
                      ))}
                      <s-button
                        variant="primary"
                        onClick={() => submitUpdate(entry.id)}
                        disabled={isSubmitting}
                      >
                        {t("common.saveChanges")}
                      </s-button>
                    </s-stack>
                  ) : null}
                </s-stack>
              </s-box>
            ))}
          </s-stack>
        )}
      </s-section>

      <s-box slot="aside">
        <s-section heading={t("common.storefront")}>
          <s-stack gap="small">
            <s-paragraph>{t("contentManager.storefrontBody")}</s-paragraph>
            <s-text tone="neutral">{t("common.categoriesHint")}</s-text>
          </s-stack>
        </s-section>
      </s-box>
    </s-page>
  );
}
