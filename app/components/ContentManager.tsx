import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { createPortal } from "react-dom";
import { useFetcher, useNavigate, useSearchParams } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import type { ContentTypeConfig, ContentTypeKey, FieldConfig } from "../models/content-types";
import { CONTENT_TAB_KEYS, getLocalizedContentType } from "../models/content-types";
import type { MetaobjectEntry } from "../utils/metaobjects.server";
import type { StoreProduct } from "../utils/products.shared";
import {
  entryIncludesProduct,
  getProductTitles,
} from "../utils/products.shared";
import { isRichTextJson, richTextToHtml, richTextToPlainText } from "../utils/rich-text.shared";
import { uploadFileToShopify } from "./rich-text/shopify-media";
import { useI18n } from "../i18n/use-i18n";
import RichTextEditor from "./RichTextEditor";
import "./ContentManager.css";

interface ContentManagerProps {
  config: ContentTypeConfig;
  contentKey: ContentTypeKey;
  entries: MetaobjectEntry[];
  products: StoreProduct[];
  categories?: MetaobjectEntry[];
  tabCounts?: Record<string, number> | null;
}

type FieldValues = Record<string, string>;

type FieldElement = HTMLElement & {
  value?: string;
  checked?: boolean;
};

function readFieldValue(element: FieldElement | null): string {
  return element?.value ?? "";
}

function escapePlainText(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function multilineToEditorHtml(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (trimmed.includes("<")) return value;
  return trimmed
    .split(/\r?\n/)
    .map((line) => `<p>${escapePlainText(line) || "<br>"}</p>`)
    .join("");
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
    const fallbackValue =
      !rawValue && field.key === "answer_html"
        ? entry.fields.answer ?? ""
        : !rawValue && field.key === "body_html"
          ? entry.fields.body ?? ""
          : rawValue;
    if (field.inputType === "richtext") {
      values[field.key] = richTextToHtml(fallbackValue);
    } else if (field.inputType === "textarea") {
      values[field.key] = multilineToEditorHtml(fallbackValue);
    } else if (field.inputType === "html") {
      values[field.key] = isRichTextJson(fallbackValue)
        ? richTextToHtml(fallbackValue)
        : fallbackValue;
    } else {
      values[field.key] = fallbackValue;
    }
  }

  return values;
}

function nextSortOrder(entries: MetaobjectEntry[]): number {
  return (
    Math.max(-1, ...entries.map((entry) => Number(entry.fields.sort_order || 0))) + 1
  );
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

/* ------------------------------------------------------------------ */
/*  表单字段组件                                                       */
/* ------------------------------------------------------------------ */

/** 获取已发布的标签名称列表 */
function getPublishedCategoryNames(categories: MetaobjectEntry[]): string[] {
  return categories
    .filter((cat) => cat.fields.published === "true")
    .map((cat) => cat.fields.name)
    .filter(Boolean);
}

/** 标签下拉选择组件 */
function CategorySelectField({
  field,
  value,
  categories,
  onChange,
}: {
  field: FieldConfig;
  value: string;
  categories: MetaobjectEntry[];
  onChange: (key: string, value: string) => void;
}) {
  const { t } = useI18n();
  const categoryNames = getPublishedCategoryNames(categories);

  return (
    <s-select
      label={field.label}
      name={field.key}
      value={value}
      placeholder={t("common.selectCategory")}
      details={
        categoryNames.length === 0 ? t("common.categoriesHint") : undefined
      }
      onChange={(event) => {
        onChange(field.key, readFieldValue(event.currentTarget as FieldElement));
      }}
    >
      <s-option value="">{t("common.selectCategory")}</s-option>
      {categoryNames.map((name) => (
        <s-option key={name} value={name}>
          {name}
        </s-option>
      ))}
    </s-select>
  );
}

function FileUploadField({
  field,
  value,
  onChange,
}: {
  field: FieldConfig;
  value: string;
  onChange: (key: string, value: string) => void;
}) {
  const { t } = useI18n();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");

  const handleChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    if (!file) return;

    setUploading(true);
    setError("");
    try {
      const url = await uploadFileToShopify(file);
      onChange(field.key, url);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("messages.somethingWrong"));
    } finally {
      setUploading(false);
    }
  };

  return (
    <s-stack gap="small">
      <s-text type="strong">{field.label}</s-text>
      <input
        type="file"
        accept=".pdf,application/pdf"
        required={field.required && !value}
        disabled={uploading}
        onChange={handleChange}
      />
      {error ? <s-text tone="critical">{error}</s-text> : null}
      {uploading ? <s-text tone="neutral">{t("contentManager.uploadingPdf")}</s-text> : null}
      {value ? (
        <s-link href={value} target="_blank">
          {t("contentManager.viewPdf")}
        </s-link>
      ) : (
        <s-text tone="neutral">{t("contentManager.pdfHint")}</s-text>
      )}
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
  categories,
  contentKey,
  onChange,
}: {
  field: FieldConfig;
  value: string;
  categories: MetaobjectEntry[];
  contentKey: ContentTypeKey;
  onChange: (key: string, value: string) => void;
}) {
  if (
    field.inputType === "richtext" ||
    field.inputType === "html" ||
    field.inputType === "textarea"
  ) {
    return (
      <RichTextEditor
        label={field.label}
        value={value}
        required={field.required}
        onChange={(nextValue) => onChange(field.key, nextValue)}
      />
    );
  }

  if (contentKey === "faq" && field.key === "published") {
    return (
      <s-switch
        label={field.label}
        checked={value === "true"}
        onChange={(event) => {
          const target = event.currentTarget as FieldElement;
          onChange(field.key, target.checked ? "true" : "false");
        }}
      />
    );
  }

  if (field.inputType === "category") {
    return (
      <CategorySelectField
        field={field}
        value={value}
        categories={categories}
        onChange={onChange}
      />
    );
  }

  if (field.inputType === "file") {
    return <FileUploadField field={field} value={value} onChange={onChange} />;
  }

  return <WebComponentField field={field} value={value} onChange={onChange} />;
}

function editorFields(fields: FieldConfig[]): FieldConfig[] {
  const visible = fields.filter((field) => field.inputType !== "products");
  const category = visible.filter((field) => field.key === "category");
  const published = visible.filter((field) => field.key === "published");
  const rest = visible.filter(
    (field) =>
      field.key !== "category" &&
      field.key !== "published" &&
      field.key !== "sort_order",
  );

  return [...rest, ...category, ...published];
}

/* ------------------------------------------------------------------ */
/*  弹窗表单组件                                                       */
/* ------------------------------------------------------------------ */

/** 表单模式：新增 或 编辑 */
type ModalMode = "create" | "edit";

function ContentForm({
  mode,
  config,
  values,
  categories,
  isSubmitting,
  onChange,
  onSave,
  onClose,
}: {
  mode: ModalMode;
  config: ContentTypeConfig;
  values: FieldValues;
  categories: MetaobjectEntry[];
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

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  return createPortal(
    <div className="content-modal">
      <button
        type="button"
        className="content-modal__backdrop"
        aria-label={t("contentManager.cancel")}
        onClick={onClose}
      />
      <div
        className="content-modal__dialog"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="content-modal__header">
          <s-heading>{title}</s-heading>
          <button
            type="button"
            className="content-modal__close"
            aria-label={t("contentManager.cancel")}
            onClick={onClose}
          >
            ×
          </button>
        </div>
        <div className="content-modal__body">
          <s-stack gap="base">
            {editorFields(config.fields).map((field) => (
              <ContentField
                key={field.key}
                field={field}
                value={values[field.key] ?? ""}
                categories={categories}
                contentKey={config.key}
                onChange={onChange}
              />
            ))}
          </s-stack>
        </div>
        <div className="content-modal__footer">
          <s-button variant="secondary" onClick={onClose}>
            {t("contentManager.cancel")}
          </s-button>
          <s-button
            variant="primary"
            onClick={onSave}
            disabled={isSubmitting}
            loading={isSubmitting}
          >
            {submitLabel}
          </s-button>
        </div>
      </div>
    </div>,
    document.body,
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

  if (field.inputType === "html" || field.inputType === "textarea") {
    const plainText = raw.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ");
    return truncateText(plainText);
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
  categories = [],
  tabCounts = null,
}: ContentManagerProps) {
  const { t, locale } = useI18n();
  const shopify = useAppBridge();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const fetcher = useFetcher<{ ok?: boolean; message?: string }>();
  const presetProduct = searchParams.get("product") ?? "";
  const filteredProduct = products.find((product) => product.handle === presetProduct);
  const filteredProductTitle = filteredProduct?.title || presetProduct;
  const visibleEntries = useMemo(() => {
    if (!presetProduct) return entries;

    const product = filteredProduct ?? {
      handle: presetProduct,
      title: presetProduct,
    };

    return entries.filter((entry) =>
      entryIncludesProduct(entry.fields.product_model ?? "", product),
    );
  }, [entries, filteredProduct, presetProduct]);

  const [modalMode, setModalMode] = useState<ModalMode>("create");
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formValues, setFormValues] = useState<FieldValues>(() =>
    emptyValues(config),
  );
  const [orderedEntries, setOrderedEntries] = useState(visibleEntries);
  const dragIndex = useRef<number | null>(null);

  useEffect(() => {
    setOrderedEntries(visibleEntries);
  }, [visibleEntries]);

  const isSubmitting = fetcher.state !== "idle";

  const tableColumns = useMemo(() => getTableColumns(config), [config]);

  /** 判断当前内容类型是否属于内容管理的 Tabs */
  const isContentTab = (CONTENT_TAB_KEYS as readonly string[]).includes(contentKey);

  // 切换内容类型时重置表单
  useEffect(() => {
    setFormValues(emptyValues(config));
    setEditingId(null);
    setFormOpen(false);
  }, [config.key]);

  // 提交成功后关闭弹窗
  useEffect(() => {
    if (fetcher.data?.message) {
      shopify.toast.show(fetcher.data.message, {
        isError: fetcher.data.ok === false,
      });

      if (fetcher.data.ok) {
        setFormValues(emptyValues(config));
        setFormOpen(false);
        setEditingId(null);
      }
    }
  }, [fetcher.data, shopify, config]);

  /* ---- 弹窗操作方法 ---- */

  const openCreateModal = () => {
    const values = emptyValues(config);
    if (
      presetProduct &&
      config.fields.some((field) => field.key === "product_model")
    ) {
      values.product_model = presetProduct;
    }
    if (config.fields.some((field) => field.key === "sort_order")) {
      values.sort_order = String(nextSortOrder(entries));
    }
    setModalMode("create");
    setEditingId(null);
    setFormValues(values);
    setFormOpen(true);
  };

  const openEditModal = (entry: MetaobjectEntry) => {
    const values = valuesFromEntry(config, entry);
    if (
      presetProduct &&
      config.fields.some((field) => field.key === "product_model")
    ) {
      values.product_model = presetProduct;
    }
    setModalMode("edit");
    setEditingId(entry.id);
    setFormValues(values);
    setFormOpen(true);
  };

  const closeModal = () => {
    setFormOpen(false);
    setEditingId(null);
  };

  const updateFormValue = (key: string, value: string) => {
    setFormValues((current) => ({ ...current, [key]: value }));
  };

  /* ---- 表单提交方法 ---- */

  const handleSave = () => {
    const values = { ...formValues };
    if (
      presetProduct &&
      config.fields.some((field) => field.key === "product_model")
    ) {
      values.product_model = presetProduct;
    }

    if (modalMode === "create") {
      const formData = new FormData();
      formData.set("intent", "create");
      appendFieldValues(formData, config, values);
      fetcher.submit(formData, { method: "post" });
    } else if (editingId) {
      const formData = new FormData();
      formData.set("intent", "update");
      formData.set("id", editingId);
      appendFieldValues(formData, config, values);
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
    <>
    <s-page
      heading={isContentTab ? t("nav.content") : config.heading}
      inlineSize="large"
    >
      <s-link slot="breadcrumb-actions" href="/app">
        {t("common.helpCenter")}
      </s-link>

      {presetProduct ? (
        <s-box
          padding="base"
          background="subdued"
          borderWidth="base"
          borderColor="base"
          borderRadius="base"
        >
          <s-stack direction="inline" gap="base" alignItems="center">
            {filteredProduct?.imageUrl ? (
              <s-thumbnail
                src={filteredProduct.imageUrl}
                alt={filteredProductTitle}
                size="large"
              />
            ) : null}
            <s-heading>
              {t("products.filteredHeading", { name: filteredProductTitle })}
            </s-heading>
          </s-stack>
        </s-box>
      ) : null}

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
                  onClick={() => {
                    const params = new URLSearchParams();
                    if (presetProduct) params.set("product", presetProduct);
                    const search = params.toString();
                    navigate(search ? `${tabConfig.routePath}?${search}` : tabConfig.routePath);
                  }}
                >
                  {tabConfig.heading}
                  {tabCounts ? (
                    <s-badge>{String(tabCounts[tabKey] ?? 0)}</s-badge>
                  ) : null}
                </s-button>
              );
            })}
          </s-stack>
        </s-box>
      ) : null}

      <s-section
        heading={
          isContentTab ? undefined : t("common.all", { name: config.heading })
        }
      >
        <s-stack gap="base">
          <s-grid gridTemplateColumns="1fr auto" gap="base" alignItems="center">
            <s-paragraph>{config.description}</s-paragraph>
            <s-button variant="primary" onClick={openCreateModal}>
              {t("common.add", { name: config.singularName })}
            </s-button>
          </s-grid>

          {orderedEntries.length === 0 ? (
            <s-text tone="neutral">
              {presetProduct
                ? t("products.noEntriesForProduct", { name: config.singularName })
                : t("common.noEntries")}
            </s-text>
          ) : (
            <s-stack gap="small">
              <s-text tone="neutral">{t("contentManager.dragHint")}</s-text>
              <div className="content-sort-list">
                <div
                  className="content-sort-list__header"
                  style={{
                    gridTemplateColumns: `40px repeat(${tableColumns.length}, minmax(100px, 1fr)) auto`,
                  }}
                >
                  <span>{t("contentManager.reorder")}</span>
                  {tableColumns.map((col) => (
                    <span key={col.key}>{col.label}</span>
                  ))}
                  <span>{t("contentManager.actions")}</span>
                </div>
                {orderedEntries.map((entry, index) => (
                  <div
                    key={entry.id}
                    className="content-sort-list__row"
                    style={{
                      gridTemplateColumns: `40px repeat(${tableColumns.length}, minmax(100px, 1fr)) auto`,
                    }}
                    draggable
                    onDragStart={() => {
                      dragIndex.current = index;
                    }}
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={() => {
                      const from = dragIndex.current;
                      dragIndex.current = null;
                      if (from == null || from === index) return;
                      const next = [...orderedEntries];
                      const [moved] = next.splice(from, 1);
                      next.splice(index, 0, moved);
                      setOrderedEntries(next);
                      const formData = new FormData();
                      formData.set("intent", "reorder");
                      formData.set("ids", JSON.stringify(next.map((item) => item.id)));
                      fetcher.submit(formData, { method: "post" });
                    }}
                  >
                    <span className="content-drag-handle" aria-hidden="true">
                      ⋮⋮
                    </span>
                    {tableColumns.map((col) => (
                      <span key={`${entry.id}-${col.key}`}>
                        {col.key === "published" ? (
                          <s-badge
                            tone={isPublished(entry) ? "success" : "warning"}
                          >
                            {getCellValue(entry, col, products, t)}
                          </s-badge>
                        ) : (
                          getCellValue(entry, col, products, t)
                        )}
                      </span>
                    ))}
                    <s-stack direction="inline" gap="small">
                      <s-button onClick={() => openEditModal(entry)}>
                        {t("common.edit")}
                      </s-button>
                      <s-button
                        tone="critical"
                        onClick={() => submitDelete(entry.id)}
                        disabled={isSubmitting}
                      >
                        {t("common.delete")}
                      </s-button>
                    </s-stack>
                  </div>
                ))}
              </div>
            </s-stack>
          )}
        </s-stack>
      </s-section>
    </s-page>
    {formOpen ? (
      <ContentForm
        key={editingId ?? "create"}
        mode={modalMode}
        config={config}
        values={formValues}
        categories={categories}
        isSubmitting={isSubmitting}
        onChange={updateFormValue}
        onSave={handleSave}
        onClose={closeModal}
      />
    ) : null}
    </>
  );
}
