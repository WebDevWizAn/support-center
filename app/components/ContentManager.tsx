import { useEffect, useMemo, useState } from "react";
import { useFetcher, useNavigate } from "react-router";
import { Modal, TitleBar, useAppBridge } from "@shopify/app-bridge-react";
import type { ContentTypeConfig, ContentTypeKey, FieldConfig } from "../models/content-types";
import { CONTENT_TAB_KEYS, getLocalizedContentType } from "../models/content-types";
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
  contentKey: ContentTypeKey;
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

/* ------------------------------------------------------------------ */
/*  表单字段组件                                                       */
/* ------------------------------------------------------------------ */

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

/* ------------------------------------------------------------------ */
/*  弹窗表单组件                                                       */
/* ------------------------------------------------------------------ */

/** 弹窗模式：新增 或 编辑 */
type ModalMode = "create" | "edit";

/** 弹窗 ID，用于 shopify.modal.show() / hide() */
const MODAL_ID = "content-form-modal";

function ContentModal({
  mode,
  config,
  values,
  products,
  isSubmitting,
  onChange,
  onSave,
  onClose,
}: {
  mode: ModalMode;
  config: ContentTypeConfig;
  values: FieldValues;
  products: StoreProduct[];
  isSubmitting: boolean;
  onChange: (key: string, value: string) => void;
  onSave: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();

  const title =
    mode === "create"
      ? t("common.create", { name: config.singularName })
      : t("contentManager.editTitle", { name: config.singularName });

  const submitLabel =
    mode === "create"
      ? t("common.add", { name: config.singularName })
      : t("common.saveChanges");

  return (
    <Modal id={MODAL_ID} variant="large" onHide={onClose}>
      <s-box padding="base">
        <s-stack gap="base">
          {config.fields.map((field) => (
            <ContentField
              key={field.key}
              field={field}
              value={values[field.key] ?? ""}
              products={products}
              onChange={onChange}
            />
          ))}
        </s-stack>
      </s-box>
      <TitleBar title={title}>
        <button onClick={onClose}>
          {t("contentManager.cancel")}
        </button>
        <button
          variant="primary"
          onClick={onSave}
          disabled={isSubmitting}
        >
          {submitLabel}
        </button>
      </TitleBar>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/*  表格中单元格值的格式化                                              */
/* ------------------------------------------------------------------ */

/** 截断过长的文本用于表格展示 */
function truncateText(text: string, maxLength = 60): string {
  if (!text) return "—";
  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength)}…`;
}

/** 根据字段类型返回适合表格展示的摘要文本 */
function getCellValue(
  entry: MetaobjectEntry,
  field: FieldConfig,
  products: StoreProduct[],
  t: ReturnType<typeof useI18n>["t"],
): string {
  const raw = entry.fields[field.key] ?? "";

  if (field.inputType === "boolean") {
    return raw === "true" ? t("common.published") : t("common.draft");
  }

  if (field.inputType === "products") {
    const titles = getProductTitles(raw, products);
    if (titles.length === 0) return "—";
    return titles.join(", ");
  }

  if (field.inputType === "richtext") {
    return truncateText(richTextToPlainText(raw));
  }

  return truncateText(raw);
}

/* ------------------------------------------------------------------ */
/*  选择要在表格中显示的列                                              */
/* ------------------------------------------------------------------ */

/** 获取表格展示的列（选前几个关键字段 + 状态） */
function getTableColumns(config: ContentTypeConfig): FieldConfig[] {
  // 始终包含 listField 对应的字段
  const columns: FieldConfig[] = [];
  const addedKeys = new Set<string>();

  // 先加入列表标识字段
  const listField = config.fields.find((f) => f.key === config.listField);
  if (listField) {
    columns.push(listField);
    addedKeys.add(listField.key);
  }

  // 再加入其他重要字段（排除排序和列表字段，最多再取 3 个）
  const skipKeys = new Set(["sort_order", "published"]);
  for (const field of config.fields) {
    if (addedKeys.has(field.key) || skipKeys.has(field.key)) continue;
    if (columns.length >= 4) break;
    columns.push(field);
    addedKeys.add(field.key);
  }

  // 最后加入发布状态列
  const publishedField = config.fields.find((f) => f.key === "published");
  if (publishedField) {
    columns.push(publishedField);
  }

  return columns;
}

/* ------------------------------------------------------------------ */
/*  主组件                                                             */
/* ------------------------------------------------------------------ */

export default function ContentManager({
  config,
  contentKey,
  entries,
  products,
}: ContentManagerProps) {
  const { t, locale } = useI18n();
  const shopify = useAppBridge();
  const navigate = useNavigate();
  const fetcher = useFetcher<{ ok?: boolean; message?: string }>();

  // 弹窗状态
  const [modalMode, setModalMode] = useState<ModalMode>("create");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formValues, setFormValues] = useState<FieldValues>(() =>
    emptyValues(config),
  );

  const isSubmitting = fetcher.state !== "idle";

  const tableColumns = useMemo(() => getTableColumns(config), [config]);

  /** 判断当前内容类型是否属于内容管理的 Tabs */
  const isContentTab = CONTENT_TAB_KEYS.includes(contentKey);

  // 切换内容类型时重置状态
  useEffect(() => {
    setFormValues(emptyValues(config));
    setEditingId(null);
  }, [config.key]);

  // 提交成功后关闭弹窗
  useEffect(() => {
    if (fetcher.data?.message) {
      shopify.toast.show(fetcher.data.message, {
        isError: fetcher.data.ok === false,
      });

      if (fetcher.data.ok) {
        setFormValues(emptyValues(config));
        shopify.modal.hide(MODAL_ID);
        setEditingId(null);
      }
    }
  }, [fetcher.data, shopify, config]);

  /* ---- 弹窗操作方法 ---- */

  const openCreateModal = () => {
    setModalMode("create");
    setEditingId(null);
    setFormValues(emptyValues(config));
    shopify.modal.show(MODAL_ID);
  };

  const openEditModal = (entry: MetaobjectEntry) => {
    setModalMode("edit");
    setEditingId(entry.id);
    setFormValues(valuesFromEntry(config, entry));
    shopify.modal.show(MODAL_ID);
  };

  const closeModal = () => {
    shopify.modal.hide(MODAL_ID);
    setEditingId(null);
  };

  const updateFormValue = (key: string, value: string) => {
    setFormValues((current) => ({ ...current, [key]: value }));
  };

  /* ---- 表单提交方法 ---- */

  const handleSave = () => {
    if (modalMode === "create") {
      const formData = new FormData();
      formData.set("intent", "create");
      appendFieldValues(formData, config, formValues);
      fetcher.submit(formData, { method: "post" });
    } else if (editingId) {
      const formData = new FormData();
      formData.set("intent", "update");
      formData.set("id", editingId);
      appendFieldValues(formData, config, formValues);
      fetcher.submit(formData, { method: "post" });
    }
  };

  const submitDelete = (id: string) => {
    const formData = new FormData();
    formData.set("intent", "delete");
    formData.set("id", id);
    fetcher.submit(formData, { method: "post" });
  };

  return (
    <s-page heading={isContentTab ? t("nav.content") : config.heading} fullWidth>
      <s-link slot="breadcrumb-actions" href="/app">
        {t("common.helpCenter")}
      </s-link>

      {/* 仅内容管理页面显示二级导航 Tabs */}
      {isContentTab ? (
        <s-box paddingBlock="small">
          <s-stack direction="inline" gap="small">
            {CONTENT_TAB_KEYS.map((tabKey) => {
              const tabConfig = getLocalizedContentType(tabKey, locale);
              const isActive = tabKey === contentKey;
              return (
                <s-button
                  key={tabKey}
                  id={`tab-${tabKey}`}
                  variant={isActive ? "primary" : "secondary"}
                  onClick={() => navigate(tabConfig.routePath)}
                >
                  {tabConfig.heading}
                </s-button>
              );
            })}
          </s-stack>
        </s-box>
      ) : null}

      <s-section heading={t("common.all", { name: config.heading })}>
        {/* 顶部操作栏：描述 + 新增按钮 */}
        <s-stack gap="base">
          <s-stack direction="inline" gap="base">
            <s-paragraph>{config.description}</s-paragraph>
            <s-button variant="primary" onClick={openCreateModal}>
              {t("common.add", { name: config.singularName })}
            </s-button>
          </s-stack>

          {/* 数据表格 */}
          {entries.length === 0 ? (
            <s-text tone="neutral">{t("common.noEntries")}</s-text>
          ) : (
            <s-box>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr>
                    {tableColumns.map((col) => (
                      <th
                        key={col.key}
                        style={{
                          textAlign: "left",
                          padding: "12px 16px",
                          borderBottom: "1px solid var(--s-color-border-base, #e3e3e3)",
                          fontWeight: 600,
                          fontSize: "13px",
                          color: "var(--s-color-text-secondary, #616161)",
                        }}
                      >
                        {col.label}
                      </th>
                    ))}
                    <th
                      style={{
                        textAlign: "right",
                        padding: "12px 16px",
                        borderBottom: "1px solid var(--s-color-border-base, #e3e3e3)",
                        fontWeight: 600,
                        fontSize: "13px",
                        color: "var(--s-color-text-secondary, #616161)",
                      }}
                    >
                      {t("contentManager.actions")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((entry) => (
                    <tr
                      key={entry.id}
                      style={{
                        borderBottom: "1px solid var(--s-color-border-base, #e3e3e3)",
                      }}
                    >
                      {tableColumns.map((col) => (
                        <td
                          key={`${entry.id}-${col.key}`}
                          style={{
                            padding: "12px 16px",
                            fontSize: "14px",
                            verticalAlign: "middle",
                          }}
                        >
                          {col.key === "published" ? (
                            <s-badge tone={isPublished(entry) ? "success" : "warning"}>
                              {getCellValue(entry, col, products, t)}
                            </s-badge>
                          ) : (
                            getCellValue(entry, col, products, t)
                          )}
                        </td>
                      ))}

                      {/* 操作列 */}
                      <td
                        style={{
                          padding: "12px 16px",
                          textAlign: "right",
                          verticalAlign: "middle",
                        }}
                      >
                        <s-stack direction="inline" gap="base">
                          <s-button
                            tone="critical"
                            onClick={() => submitDelete(entry.id)}
                            disabled={isSubmitting}
                          >
                            {t("common.delete")}
                          </s-button>
                          <s-button
                            onClick={() => openEditModal(entry)}
                          >
                            {t("common.edit")}
                          </s-button>
                        </s-stack>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </s-box>
          )}
        </s-stack>
      </s-section>

      {/* 新增 / 编辑弹窗 */}
      <ContentModal
        mode={modalMode}
        config={config}
        values={formValues}
        products={products}
        isSubmitting={isSubmitting}
        onChange={updateFormValue}
        onSave={handleSave}
        onClose={closeModal}
      />
    </s-page>
  );
}
