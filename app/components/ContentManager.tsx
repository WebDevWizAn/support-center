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
  categories?: MetaobjectEntry[];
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

/** 获取已发布的分类名称列表 */
function getPublishedCategoryNames(categories: MetaobjectEntry[]): string[] {
  return categories
    .filter((cat) => cat.fields.published === "true")
    .map((cat) => cat.fields.name)
    .filter(Boolean);
}

/** 分类下拉选择组件 */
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
    <s-stack gap="small">
      <s-text type="strong">{field.label}</s-text>
      <select
        value={value}
        onChange={(event) => {
          onChange(field.key, event.target.value);
        }}
        style={{
          width: "100%",
          padding: "8px 12px",
          fontSize: "14px",
          lineHeight: "20px",
          border: "1px solid var(--s-color-border-base, #8a8a8a)",
          borderRadius: "8px",
          backgroundColor: "var(--s-color-bg-fill, #fff)",
          color: "var(--s-color-text-base, #1a1a1a)",
          appearance: "auto",
          cursor: "pointer",
        }}
      >
        <option value="">{t("common.selectCategory")}</option>
        {categoryNames.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </select>
      {categoryNames.length === 0 && (
        <s-text tone="neutral">{t("common.categoriesHint")}</s-text>
      )}
    </s-stack>
  );
}

import { useRef } from "react";

function RichTextEditor({
  label,
  value,
  onChange,
  required,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
}) {
  const editorRef = useRef<HTMLDivElement>(null);
  const [isHtmlMode, setIsHtmlMode] = useState(false);
  const [htmlValue, setHtmlValue] = useState(value);

  useEffect(() => {
    if (editorRef.current && !isHtmlMode) {
      if (editorRef.current.innerHTML !== value) {
        editorRef.current.innerHTML = value || "<p><br></p>";
      }
    }
    setHtmlValue(value);
  }, [value, isHtmlMode]);

  const handleEditorInput = () => {
    if (editorRef.current) {
      onChange(editorRef.current.innerHTML);
    }
  };

  const handleTextAreaChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setHtmlValue(e.target.value);
    onChange(e.target.value);
  };

  const execCmd = (command: string, value: string = "") => {
    document.execCommand(command, false, value);
    handleEditorInput();
  };

  const insertImage = () => {
    const url = prompt("请输入图片 URL / Enter Image URL:");
    if (url) {
      const imgHtml = `<img src="${url}" style="max-width: 100%; height: auto; border-radius: 6px; margin: 12px 0; display: block;" alt="Image" />`;
      if (isHtmlMode) {
        onChange(value + imgHtml);
      } else {
        editorRef.current?.focus();
        document.execCommand("insertHTML", false, imgHtml);
        handleEditorInput();
      }
    }
  };

  const insertVideo = () => {
    const url = prompt("请输入视频 URL 或 YouTube 分享链接 / Enter Video URL or YouTube Share Link:");
    if (url) {
      let videoHtml = "";
      const youtubeReg = /(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?)\/|.*[?&]v=)|youtu\.be\/)([^"&?\/\s]{11})/;
      const ytMatch = url.match(youtubeReg);
      
      if (ytMatch && ytMatch[1]) {
        const embedUrl = `https://www.youtube.com/embed/${ytMatch[1]}`;
        videoHtml = `<div style="position: relative; padding-bottom: 56.25%; height: 0; overflow: hidden; max-width: 100%; height: auto; border-radius: 6px; margin: 12px 0;">
          <iframe src="${embedUrl}" frameborder="0" allowfullscreen style="position: absolute; top: 0; left: 0; width: 100%; height: 100%; border-radius: 6px;"></iframe>
        </div>`;
      } else {
        videoHtml = `<video src="${url}" controls style="max-width: 100%; height: auto; border-radius: 6px; margin: 12px 0; display: block;"></video>`;
      }

      if (isHtmlMode) {
        onChange(value + videoHtml);
      } else {
        editorRef.current?.focus();
        document.execCommand("insertHTML", false, videoHtml);
        handleEditorInput();
      }
    }
  };

  return (
    <div style={{
      border: "1px solid var(--s-color-border-base, #e3e3e3)",
      borderRadius: "8px",
      backgroundColor: "var(--s-color-bg-fill, #fff)",
      display: "flex",
      flexDirection: "column",
      minHeight: "320px",
      fontFamily: "Inter, sans-serif",
      boxShadow: "0 1px 3px rgba(0, 0, 0, 0.05)"
    }}>
      <div style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        padding: "8px 12px",
        borderBottom: "1px solid var(--s-color-border-base, #e3e3e3)",
        backgroundColor: "#f9f9f9",
        borderTopLeftRadius: "8px",
        borderTopRightRadius: "8px",
      }}>
        <span style={{ fontSize: "13px", fontWeight: 600, color: "#1a1a1a" }}>
          {label} {required && <span style={{ color: "#d72c0d" }}>*</span>}
        </span>
        <button
          type="button"
          onClick={() => setIsHtmlMode(!isHtmlMode)}
          style={{
            padding: "4px 8px",
            fontSize: "12px",
            border: "1px solid #ccc",
            borderRadius: "4px",
            background: "#fff",
            cursor: "pointer",
            color: "#616161"
          }}
        >
          {isHtmlMode ? "可视化编辑器" : "HTML代码模式"}
        </button>
      </div>

      {!isHtmlMode && (
        <div style={{
          display: "flex",
          flexWrap: "wrap",
          gap: "4px",
          padding: "6px 12px",
          borderBottom: "1px solid var(--s-color-border-base, #e3e3e3)",
          backgroundColor: "#f4f4f4",
          alignItems: "center"
        }}>
          <button type="button" onClick={() => execCmd("bold")} style={btnStyle} title="加粗"><b>B</b></button>
          <button type="button" onClick={() => execCmd("italic")} style={btnStyle} title="斜体"><i>I</i></button>
          <button type="button" onClick={() => execCmd("underline")} style={btnStyle} title="下划线"><u>U</u></button>
          <div style={divStyle} />
          <button type="button" onClick={() => execCmd("formatBlock", "H3")} style={btnStyle} title="标题3">H3</button>
          <button type="button" onClick={() => execCmd("formatBlock", "p")} style={btnStyle} title="段落">P</button>
          <button type="button" onClick={() => execCmd("insertUnorderedList")} style={btnStyle} title="列表">• 列表</button>
          <div style={divStyle} />
          <button type="button" onClick={insertImage} style={btnStyle} title="图片">
            <svg style={icoStyle} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="3" y="3" width="18" height="18" rx="2"></rect>
              <circle cx="8.5" cy="8.5" r="1.5"></circle>
              <polyline points="21 15 16 10 5 21"></polyline>
            </svg>
            图片
          </button>
          <button type="button" onClick={insertVideo} style={btnStyle} title="视频">
            <svg style={icoStyle} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <polygon points="23 7 16 12 23 17 23 7"></polygon>
              <rect x="1" y="5" width="15" height="14" rx="2" ry="2"></rect>
            </svg>
            视频
          </button>
        </div>
      )}

      <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
        {isHtmlMode ? (
          <textarea
            value={htmlValue}
            onChange={handleTextAreaChange}
            placeholder="请在此输入富文本 HTML 代码..."
            style={{
              flex: 1,
              width: "100%",
              minHeight: "260px",
              padding: "12px",
              fontSize: "13px",
              fontFamily: "monospace",
              border: "none",
              outline: "none",
              resize: "vertical",
              borderBottomLeftRadius: "8px",
              borderBottomRightRadius: "8px",
              boxSizing: "border-box"
            }}
          />
        ) : (
          <div
            ref={editorRef}
            contentEditable
            onInput={handleEditorInput}
            style={{
              flex: 1,
              minHeight: "260px",
              padding: "12px",
              fontSize: "14px",
              lineHeight: "1.6",
              outline: "none",
              backgroundColor: "#fff",
              borderBottomLeftRadius: "8px",
              borderBottomRightRadius: "8px",
              overflowY: "auto",
              boxSizing: "border-box"
            }}
          />
        )}
      </div>
    </div>
  );
}

const btnStyle = {
  padding: "4px 8px",
  fontSize: "12px",
  border: "1px solid transparent",
  borderRadius: "4px",
  background: "transparent",
  cursor: "pointer",
  color: "#4a4a4a",
  display: "flex",
  alignItems: "center",
  gap: "4px",
};

const icoStyle = {
  width: "12px",
  height: "12px",
};

const divStyle = {
  width: "1px",
  height: "16px",
  background: "#e3e3e3",
  margin: "0 4px",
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
  categories,
  onChange,
}: {
  field: FieldConfig;
  value: string;
  products: StoreProduct[];
  categories: MetaobjectEntry[];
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

  if (field.inputType === "html") {
    return (
      <RichTextEditor
        label={field.label}
        value={value}
        required={field.required}
        onChange={(val) => onChange(field.key, val)}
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
  categories,
  isSubmitting,
  onChange,
  onSave,
  onClose,
}: {
  mode: ModalMode;
  config: ContentTypeConfig;
  values: FieldValues;
  products: StoreProduct[];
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
              categories={categories}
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

  if (field.inputType === "html") {
    const plainText = raw.replace(/<[^>]*>/g, "");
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
        categories={categories}
        isSubmitting={isSubmitting}
        onChange={updateFormValue}
        onSave={handleSave}
        onClose={closeModal}
      />
    </s-page>
  );
}
