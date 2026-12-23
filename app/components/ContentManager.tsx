import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { createPortal } from "react-dom";
import { useFetcher, useLocation, useNavigate, useSearchParams } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import type { ContentTypeConfig, ContentTypeKey, FieldConfig } from "../models/content-types";
import {
  CONTENT_TAB_KEYS,
  getLocalizedContentType,
  TRANSLATABLE_FIELD_KEYS,
} from "../models/content-types";
import type { MetaobjectEntry } from "../utils/metaobjects.server";
import type { ContentLanguageOption } from "../utils/translations.shared";
import type { StoreProduct } from "../utils/products.shared";
import {
  entryIncludesProduct,
  getProductTitles,
  PRODUCT_FIELD_KEY,
  productAssociationValue,
} from "../utils/products.shared";
import {
  formatCategoryTags,
  parseCategoryTags,
  serializeCategoryTags,
} from "../utils/category-tags.shared";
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
  contentLanguages?: ContentLanguageOption[];
  selectedLanguage?: ContentLanguageOption;
  translationError?: string | null;
}

type FieldValues = Record<string, string>;

type FieldElement = HTMLElement & {
  value?: string;
  values?: string[];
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

function applyTranslatedFormValues(
  config: ContentTypeConfig,
  current: FieldValues,
  translated: Record<string, string>,
): FieldValues {
  const next = { ...current };
  for (const field of config.fields) {
    if (!(field.key in translated)) continue;
    const value = translated[field.key] ?? "";
    if (field.inputType === "richtext") {
      next[field.key] = richTextToHtml(value);
    } else if (field.inputType === "textarea") {
      next[field.key] = multilineToEditorHtml(value);
    } else if (field.inputType === "html") {
      next[field.key] = isRichTextJson(value) ? richTextToHtml(value) : value;
    } else {
      next[field.key] = value;
    }
  }
  return next;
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

/** 标签下拉多选组件 */
function CategorySelectField({
  field,
  value,
  categories,
  disabled,
  onChange,
}: {
  field: FieldConfig;
  value: string;
  categories: MetaobjectEntry[];
  disabled?: boolean;
  onChange: (key: string, value: string) => void;
}) {
  const { t } = useI18n();
  const popoverId = `category-multiselect-${field.key}`;
  const selected = parseCategoryTags(value);
  const categoryNames = getPublishedCategoryNames(categories);
  const options = [
    ...selected.filter((name) => !categoryNames.includes(name)),
    ...categoryNames,
  ];
  const displayValue =
    selected.length > 0
      ? formatCategoryTags(value)
      : t("common.selectCategoryPlaceholder");

  return (
    <div className="category-multiselect">
      <s-stack gap="small-200">
        <s-text>{field.label}</s-text>
        <s-button
          commandFor={popoverId}
          variant="secondary"
          icon="caret-down"
          disabled={disabled}
          inlineSize="fill"
        >
          {displayValue}
        </s-button>
        <s-popover id={popoverId} inlineSize="320px" maxBlockSize="240px">
          <s-box padding="small">
            {options.length === 0 ? (
              <s-text tone="neutral">{t("common.categoriesHint")}</s-text>
            ) : (
              <s-choice-list
                label={field.label}
                labelAccessibilityVisibility="exclusive"
                name={field.key}
                multiple
                values={selected}
                disabled={disabled}
                onChange={(event) => {
                  const nextValues =
                    (event.currentTarget as FieldElement).values ?? [];
                  onChange(field.key, serializeCategoryTags(nextValues));
                }}
              >
                {options.map((name) => (
                  <s-choice key={name} value={name}>
                    {name}
                  </s-choice>
                ))}
              </s-choice-list>
            )}
          </s-box>
        </s-popover>
        <s-text tone="neutral">
          {options.length === 0
            ? t("common.categoriesHint")
            : t("common.selectCategory")}
        </s-text>
      </s-stack>
    </div>
  );
}

function FileUploadField({
  field,
  value,
  disabled,
  onChange,
}: {
  field: FieldConfig;
  value: string;
  disabled?: boolean;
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
        disabled={uploading || disabled}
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
  disabled,
  onChange,
}: {
  field: FieldConfig;
  value: string;
  disabled?: boolean;
  onChange: (key: string, value: string) => void;
}) {
  if (field.inputType === "boolean") {
    return (
      <s-switch
        label={field.label}
        checked={value === "true"}
        disabled={disabled}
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
        disabled={disabled}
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
      disabled={disabled}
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
  disabled,
  onChange,
}: {
  field: FieldConfig;
  value: string;
  categories: MetaobjectEntry[];
  disabled?: boolean;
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
        onChange={(nextValue) => {
          if (!disabled) onChange(field.key, nextValue);
        }}
      />
    );
  }

  if (field.key === "published") {
    return (
      <s-switch
        label={field.label}
        checked={value === "true"}
        disabled={disabled}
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
        disabled={disabled}
        onChange={onChange}
      />
    );
  }

  if (field.inputType === "file") {
    return (
      <FileUploadField
        field={field}
        value={value}
        disabled={disabled}
        onChange={onChange}
      />
    );
  }

  const cover = field.key === "video_url" ? youtubeCoverUrl(value) : "";
  return (
    <s-stack gap="small">
      <WebComponentField
        field={field}
        value={value}
        disabled={disabled}
        onChange={onChange}
      />
      {cover ? (
        <s-thumbnail src={cover} alt="" size="large"></s-thumbnail>
      ) : null}
    </s-stack>
  );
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
  translating,
  canSave,
  aiTranslating,
  onChange,
  onSave,
  onAiTranslate,
  onClose,
}: {
  mode: ModalMode;
  config: ContentTypeConfig;
  values: FieldValues;
  categories: MetaobjectEntry[];
  isSubmitting: boolean;
  translating: boolean;
  canSave: boolean;
  aiTranslating: boolean;
  onChange: (key: string, value: string) => void;
  onSave: () => void;
  onAiTranslate: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const translatableKeys = new Set(TRANSLATABLE_FIELD_KEYS[config.key]);
  const fields = editorFields(config.fields).filter((field) =>
    translating ? translatableKeys.has(field.key) || field.key === "published" : true,
  );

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
            {translating ? (
              <s-banner tone="info">{t("contentManager.translationReadOnly")}</s-banner>
            ) : null}
            {fields.map((field) => (
              <ContentField
                key={field.key}
                field={field}
                value={values[field.key] ?? ""}
                categories={categories}
                disabled={translating && !translatableKeys.has(field.key)}
                onChange={onChange}
              />
            ))}
          </s-stack>
        </div>
        <div className="content-modal__footer">
          <s-button variant="secondary" onClick={onClose}>
            {t("contentManager.cancel")}
          </s-button>
          {translating && mode === "edit" ? (
            <s-button
              variant="secondary"
              onClick={onAiTranslate}
              disabled={isSubmitting || aiTranslating || !canSave}
              loading={aiTranslating}
            >
              {t("contentManager.aiTranslate")}
            </s-button>
          ) : null}
          <s-button
            variant="primary"
            onClick={onSave}
            disabled={isSubmitting || aiTranslating || !canSave}
            loading={isSubmitting && !aiTranslating}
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

/** 表格单元格展示文本；空值显示占位符，超长由列宽截断 */
function cellDisplayText(text: string): string {
  return text || "—";
}

function youtubeCoverUrl(url: string): string {
  const match = String(url).match(
    /(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/,
  );
  return match ? `https://i.ytimg.com/vi/${match[1]}/hqdefault.jpg` : "";
}

function entryVideoCover(entry: MetaobjectEntry): string {
  const fromUrl = youtubeCoverUrl(entry.fields.video_url ?? "");
  if (fromUrl) return fromUrl;
  const html = `${entry.fields.body ?? ""} ${entry.fields.body_html ?? ""} ${entry.fields.answer_html ?? ""}`;
  const iframe = html.match(/<iframe\b[^>]*\bsrc=["']([^"']+)["']/i);
  return iframe ? youtubeCoverUrl(iframe[1]) : "";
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

  if (field.inputType === "category") {
    return cellDisplayText(formatCategoryTags(raw));
  }

  if (field.inputType === "richtext") {
    return cellDisplayText(richTextToPlainText(raw));
  }

  if (field.inputType === "html" || field.inputType === "textarea") {
    const plainText = raw.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim();
    return cellDisplayText(plainText);
  }

  return cellDisplayText(raw);
}

/* ------------------------------------------------------------------ */
/*  选择要在表格中显示的列                                              */
/* ------------------------------------------------------------------ */

const BODY_COLUMN_KEYS = new Set(["answer_html", "answer", "body", "body_html"]);

function isListLinkColumn(col: FieldConfig): boolean {
  return col.inputType === "url" || col.inputType === "file";
}

function listLinkHref(value: string | null | undefined): string {
  const raw = String(value ?? "").trim();
  return /^https?:\/\//i.test(raw) ? raw : "";
}

function isFillColumn(col: FieldConfig): boolean {
  return (
    BODY_COLUMN_KEYS.has(col.key) ||
    isListLinkColumn(col) ||
    col.key === "description"
  );
}

function listCellClassName(col: FieldConfig, config: ContentTypeConfig): string {
  const fillClass = isFillColumn(col) ? " content-sort-list__cell--fill" : "";
  if (col.key === "published") {
    return "content-sort-list__cell content-sort-list__cell--published";
  }
  if (col.key === "category") {
    return "content-sort-list__cell content-sort-list__cell--category";
  }
  if (col.key === config.listField) {
    return "content-sort-list__cell content-sort-list__cell--title";
  }
  if (BODY_COLUMN_KEYS.has(col.key)) {
    return `content-sort-list__cell content-sort-list__cell--body${fillClass}`;
  }
  if (isListLinkColumn(col)) {
    return `content-sort-list__cell content-sort-list__cell--link${fillClass}`;
  }
  return `content-sort-list__cell${fillClass}`;
}

/** 获取表格展示的列（选前几个关键字段 + 状态） */
function getTableColumns(config: ContentTypeConfig): FieldConfig[] {
  const columns: FieldConfig[] = [];
  const addedKeys = new Set<string>();

  const listField = config.fields.find((f) => f.key === config.listField);
  if (listField) {
    columns.push(listField);
    addedKeys.add(listField.key);
  }

  for (const field of config.fields) {
    if (!BODY_COLUMN_KEYS.has(field.key) || addedKeys.has(field.key)) continue;
    columns.push(field);
    addedKeys.add(field.key);
  }

  const skipKeys = new Set(["sort_order", "published", PRODUCT_FIELD_KEY, "product_model", "category"]);
  for (const field of config.fields) {
    if (addedKeys.has(field.key) || skipKeys.has(field.key)) continue;
    if (columns.length >= 4) break;
    columns.push(field);
    addedKeys.add(field.key);
  }

  const categoryField = config.fields.find((f) => f.key === "category");
  if (categoryField) {
    columns.push(categoryField);
  }

  const publishedField = config.fields.find((f) => f.key === "published");
  if (publishedField) {
    columns.push(publishedField);
  }

  return columns;
}

function listGridTemplate(columns: FieldConfig[], listField: string): string {
  const tracks = ["max-content"];

  columns.forEach((col) => {
    if (col.key === "published") {
      tracks.push("72px");
      return;
    }
    if (col.key === listField) {
      tracks.push("minmax(10em, max-content)");
      return;
    }
    if (BODY_COLUMN_KEYS.has(col.key) || isListLinkColumn(col) || col.key === "description") {
      tracks.push("minmax(140px, 1fr)");
      return;
    }
    if (col.key === "category") {
      tracks.push("minmax(88px, 140px)");
      return;
    }
    tracks.push("minmax(120px, max-content)");
  });

  tracks.push("minmax(132px, max-content)");
  return tracks.join(" ");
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
  contentLanguages = [],
  selectedLanguage,
  translationError = null,
}: ContentManagerProps) {
  const { t, locale } = useI18n();
  const shopify = useAppBridge();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const translating = Boolean(selectedLanguage && !selectedLanguage.primary);
  const canSaveTranslation =
    !translating ||
    Boolean(selectedLanguage?.available && selectedLanguage?.published);
  const fetcher = useFetcher<{
    ok?: boolean;
    message?: string;
    keepOpen?: boolean;
    translatedValues?: Record<string, string>;
  }>();
  const aiFetcher = useFetcher<{ ok?: boolean; message?: string }>();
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
      entryIncludesProduct(productAssociationValue(entry.fields), product),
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
  const [aiBulkProgress, setAiBulkProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const aiWaiter = useRef<{
    resolve: (value: { ok?: boolean; message?: string }) => void;
  } | null>(null);
  const aiSawBusy = useRef(false);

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

      if (fetcher.data.ok && fetcher.data.translatedValues) {
        setFormValues((current) =>
          applyTranslatedFormValues(config, current, fetcher.data?.translatedValues ?? {}),
        );
        return;
      }

      if (fetcher.data.ok && !fetcher.data.keepOpen) {
        setFormValues(emptyValues(config));
        setFormOpen(false);
        setEditingId(null);
      }
    }
  }, [fetcher.data, shopify, config]);

  /* ---- 弹窗操作方法 ---- */

  const openCreateModal = () => {
    if (translating) return;
    const values = emptyValues(config);
    if (
      presetProduct &&
      config.fields.some((field) => field.key === PRODUCT_FIELD_KEY)
    ) {
      values[PRODUCT_FIELD_KEY] = presetProduct;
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
      config.fields.some((field) => field.key === PRODUCT_FIELD_KEY)
    ) {
      values[PRODUCT_FIELD_KEY] = presetProduct;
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
      config.fields.some((field) => field.key === PRODUCT_FIELD_KEY)
    ) {
      values[PRODUCT_FIELD_KEY] = presetProduct;
    }

    if (modalMode === "create") {
      const formData = new FormData();
      formData.set("intent", "create");
      formData.set("contentLocale", selectedLanguage?.code ?? "primary");
      appendFieldValues(formData, config, values);
      fetcher.submit(formData, { method: "post" });
    } else if (editingId) {
      const formData = new FormData();
      formData.set("intent", "update");
      formData.set("id", editingId);
      formData.set("contentLocale", selectedLanguage?.code ?? "primary");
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

  useEffect(() => {
    if (!aiWaiter.current) return;
    if (aiFetcher.state !== "idle") {
      aiSawBusy.current = true;
      return;
    }
    if (!aiSawBusy.current) return;
    aiWaiter.current.resolve(aiFetcher.data ?? {});
    aiWaiter.current = null;
    aiSawBusy.current = false;
  }, [aiFetcher.state, aiFetcher.data]);

  const submitAiAction = (intent: string, id: string) => {
    const formData = new FormData();
    formData.set("intent", intent);
    formData.set("id", id);
    formData.set("contentLocale", selectedLanguage?.code ?? "primary");
    return new Promise<{ ok?: boolean; message?: string }>((resolve) => {
      aiSawBusy.current = false;
      aiWaiter.current = { resolve };
      aiFetcher.submit(formData, { method: "post" });
    });
  };

  const handleAiTranslate = () => {
    if (!editingId || !translating) return;
    const formData = new FormData();
    formData.set("intent", "ai-translate");
    formData.set("id", editingId);
    formData.set("contentLocale", selectedLanguage?.code ?? "primary");
    fetcher.submit(formData, { method: "post" });
  };

  const handleAiTranslateAll = async () => {
    if (!translating || !canSaveTranslation || aiBulkProgress) return;
    const pending = orderedEntries.filter(
      (entry) => entry.translationStatus !== "translated",
    );
    if (pending.length === 0) {
      shopify.toast.show(t("messages.aiTranslateNone"));
      return;
    }

    setAiBulkProgress({ done: 0, total: pending.length });
    let completed = 0;
    try {
      for (const entry of pending) {
        const result = await submitAiAction("ai-translate-save", entry.id);
        if (!result.ok) {
          throw new Error(result.message || t("messages.somethingWrong"));
        }
        completed += 1;
        setAiBulkProgress({ done: completed, total: pending.length });
      }
      shopify.toast.show(t("messages.aiTranslateDone", { count: completed }));
    } catch (error) {
      shopify.toast.show(
        t("messages.aiTranslateFailed", {
          message: error instanceof Error ? error.message : t("messages.somethingWrong"),
        }),
        { isError: true },
      );
    } finally {
      setAiBulkProgress(null);
    }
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

      {contentLanguages.length > 0 ? (
        <s-box paddingBlock="small">
          <s-stack gap="small">
            <s-select
              label={t("contentManager.language")}
              value={selectedLanguage?.code ?? "primary"}
              onChange={(event) => {
                const nextCode = readFieldValue(event.currentTarget as FieldElement);
                const params = new URLSearchParams(searchParams);
                if (!nextCode || nextCode === "primary") {
                  params.delete("lang");
                } else {
                  params.set("lang", nextCode);
                }
                const search = params.toString();
                navigate(search ? `${location.pathname}?${search}` : location.pathname);
              }}
            >
              {contentLanguages.map((language) => (
                <s-option key={language.code} value={language.code}>
                  {language.label}
                </s-option>
              ))}
            </s-select>
            {translationError ? (
              <s-banner tone="critical">{translationError}</s-banner>
            ) : null}
            {translating && selectedLanguage && !selectedLanguage.available ? (
              <s-banner tone="warning">{t("contentManager.localeUnavailable")}</s-banner>
            ) : null}
            {translating && selectedLanguage?.available && !selectedLanguage.published ? (
              <s-banner tone="warning">{t("contentManager.localeUnpublished")}</s-banner>
            ) : null}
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
                    if (selectedLanguage && !selectedLanguage.primary) {
                      params.set("lang", selectedLanguage.code);
                    }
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
            {translating ? (
              <s-stack direction="inline" gap="small" alignItems="center">
                <s-text color="subdued">
                  {aiBulkProgress
                    ? t("contentManager.aiTranslating", aiBulkProgress)
                    : t("contentManager.createInDefaultLanguage")}
                </s-text>
                <s-button
                  variant="primary"
                  onClick={() => {
                    void handleAiTranslateAll();
                  }}
                  disabled={!canSaveTranslation || Boolean(aiBulkProgress) || isSubmitting}
                  loading={Boolean(aiBulkProgress)}
                >
                  {t("contentManager.aiTranslateAll")}
                </s-button>
              </s-stack>
            ) : (
              <s-button variant="primary" onClick={openCreateModal}>
                {t("common.add", { name: config.singularName })}
              </s-button>
            )}
          </s-grid>

          {orderedEntries.length === 0 ? (
            <s-text tone="neutral">
              {presetProduct
                ? t("products.noEntriesForProduct", { name: config.singularName })
                : t("common.noEntries")}
            </s-text>
          ) : (
            <s-stack gap="small">
              {translating ? null : (
                <s-text tone="neutral">{t("contentManager.dragHint")}</s-text>
              )}
              <div
                className="content-sort-list"
                style={{
                  gridTemplateColumns: listGridTemplate(tableColumns, config.listField),
                }}
              >
                <div className="content-sort-list__header">
                  <span className="content-sort-list__cell content-sort-list__cell--sort">{t("contentManager.reorder")}</span>
                  {tableColumns.map((col) => (
                    <span
                      key={col.key}
                      className={listCellClassName(col, config)}
                    >
                      {col.label}
                    </span>
                  ))}
                  <span className="content-sort-list__cell content-sort-list__cell--actions">{t("contentManager.actions")}</span>
                </div>
                {orderedEntries.map((entry, index) => (
                  <div
                    key={entry.id}
                    className="content-sort-list__row"
                    draggable={!translating}
                    onDragStart={(event) => {
                      if (translating) return;
                      const target = event.target as HTMLElement | null;
                      if (target?.closest("s-link, a")) {
                        event.preventDefault();
                        return;
                      }
                      dragIndex.current = index;
                    }}
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={() => {
                      if (translating) return;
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
                      <span
                        key={`${entry.id}-${col.key}`}
                        className={listCellClassName(col, config)}
                        title={
                          col.key === "published"
                            ? undefined
                            : getCellValue(entry, col, products, t)
                        }
                      >
                        {col.key === "published" ? (
                          <s-badge
                            tone={isPublished(entry) ? "success" : "warning"}
                          >
                            {getCellValue(entry, col, products, t)}
                          </s-badge>
                        ) : col.key === config.listField ? (
                          <span className="content-sort-list__title-row">
                            {entryVideoCover(entry) ? (
                              <s-thumbnail
                                src={entryVideoCover(entry)}
                                alt=""
                                size="small"
                              ></s-thumbnail>
                            ) : null}
                            <span
                              className="content-sort-list__text"
                              title={getCellValue(entry, col, products, t)}
                            >
                              {getCellValue(entry, col, products, t)}
                            </span>
                            {translating ? (
                              <s-badge
                                tone={
                                  entry.translationStatus === "translated"
                                    ? "success"
                                    : "warning"
                                }
                              >
                                {entry.translationStatus === "translated"
                                  ? t("contentManager.translated")
                                  : t("contentManager.untranslated")}
                              </s-badge>
                            ) : null}
                          </span>
                        ) : isListLinkColumn(col) &&
                          listLinkHref(entry.fields[col.key]) ? (
                          <s-link
                            href={listLinkHref(entry.fields[col.key])}
                            target="_blank"
                            onClick={(event) => event.stopPropagation()}
                          >
                            <span
                              className="content-sort-list__text"
                              title={getCellValue(entry, col, products, t)}
                            >
                              {getCellValue(entry, col, products, t)}
                            </span>
                          </s-link>
                        ) : (
                          <span
                            className="content-sort-list__text"
                            title={getCellValue(entry, col, products, t)}
                          >
                            {getCellValue(entry, col, products, t)}
                          </span>
                        )}
                      </span>
                    ))}
                    <span className="content-sort-list__cell content-sort-list__cell--actions">
                      <s-stack direction="inline" gap="small">
                        <s-button onClick={() => openEditModal(entry)}>
                          {t("common.edit")}
                        </s-button>
                        {translating ? null : (
                          <s-button
                            tone="critical"
                            onClick={() => submitDelete(entry.id)}
                            disabled={isSubmitting}
                          >
                            {t("common.delete")}
                          </s-button>
                        )}
                      </s-stack>
                    </span>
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
        translating={translating}
        canSave={canSaveTranslation}
        aiTranslating={
          fetcher.state !== "idle" &&
          fetcher.formData?.get("intent") === "ai-translate"
        }
        onChange={updateFormValue}
        onSave={handleSave}
        onAiTranslate={handleAiTranslate}
        onClose={closeModal}
      />
    ) : null}
    </>
  );
}
