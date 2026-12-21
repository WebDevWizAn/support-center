import type { Locale } from "../i18n/types";
import { createTranslator } from "../i18n/translator";

export type ContentTypeKey =
  | "faq"
  | "video_tutorial"
  | "tutorial"
  | "troubleshooting"
  | "manual"
  | "firmware"
  | "category";

export type FieldInputType =
  | "text"
  | "textarea"
  | "richtext"
  | "url"
  | "file"
  | "number"
  | "boolean"
  | "products"
  | "category"
  | "html";

export interface FieldConfig {
  key: string;
  label: string;
  inputType: FieldInputType;
  required?: boolean;
  placeholder?: string;
}

export interface ContentTypeConfig {
  key: ContentTypeKey;
  metaobjectType: string;
  heading: string;
  description: string;
  singularName: string;
  listField: string;
  routePath: string;
  fields: FieldConfig[];
}

interface FieldDefinition {
  key: string;
  inputType: FieldInputType;
  required?: boolean;
  placeholderKey?: string;
}

interface ContentTypeDefinition {
  key: ContentTypeKey;
  metaobjectType: string;
  listField: string;
  routePath: string;
  fields: FieldDefinition[];
}

const SHARED_FIELDS = {
  category: { key: "category", inputType: "category" as const },
  productModel: { key: "product_model", inputType: "products" as const },
  sortOrder: { key: "sort_order", inputType: "number" as const },
  published: { key: "published", inputType: "boolean" as const },
};

const CONTENT_TYPE_DEFINITIONS: Record<ContentTypeKey, ContentTypeDefinition> = {
  faq: {
    key: "faq",
    metaobjectType: "$app:faq",
    listField: "question",
    routePath: "/app/content/faq",
    fields: [
      SHARED_FIELDS.productModel,
      SHARED_FIELDS.category,
      { key: "question", inputType: "text", required: true, placeholderKey: "placeholders.faq_title" },
      { key: "answer_html", inputType: "html", required: true },
      SHARED_FIELDS.sortOrder,
      SHARED_FIELDS.published,
    ],
  },
  video_tutorial: {
    key: "video_tutorial",
    metaobjectType: "$app:video_tutorial",
    listField: "title",
    routePath: "/app/content/videos",
    fields: [
      SHARED_FIELDS.productModel,
      { key: "category", inputType: "category", placeholderKey: "placeholders.video_category" },
      { key: "title", inputType: "text", required: true, placeholderKey: "placeholders.video_title" },
      { key: "video_url", inputType: "url", required: true },
      SHARED_FIELDS.sortOrder,
      SHARED_FIELDS.published,
    ],
  },
  tutorial: {
    key: "tutorial",
    metaobjectType: "$app:tutorial",
    listField: "title",
    routePath: "/app/content/tutorials",
    fields: [
      SHARED_FIELDS.productModel,
      { key: "category", inputType: "category", placeholderKey: "placeholders.tutorial_category" },
      { key: "title", inputType: "text", required: true, placeholderKey: "placeholders.tutorial_title" },
      { key: "body", inputType: "html", required: true },
      SHARED_FIELDS.sortOrder,
      SHARED_FIELDS.published,
    ],
  },
  troubleshooting: {
    key: "troubleshooting",
    metaobjectType: "$app:troubleshooting",
    listField: "title",
    routePath: "/app/content/troubleshooting",
    fields: [
      SHARED_FIELDS.productModel,
      { key: "category", inputType: "category", placeholderKey: "placeholders.troubleshooting_category" },
      { key: "title", inputType: "text", required: true, placeholderKey: "placeholders.troubleshooting_title" },
      { key: "body_html", inputType: "html", required: true },
      SHARED_FIELDS.sortOrder,
      SHARED_FIELDS.published,
    ],
  },
  manual: {
    key: "manual",
    metaobjectType: "$app:manual",
    listField: "title",
    routePath: "/app/content/manuals",
    fields: [
      SHARED_FIELDS.productModel,
      { key: "category", inputType: "category", placeholderKey: "placeholders.manual_category" },
      { key: "title", inputType: "text", required: true, placeholderKey: "placeholders.manual_title" },
      { key: "file_url", inputType: "file", required: true, placeholderKey: "placeholders.manual_file" },
      SHARED_FIELDS.sortOrder,
      SHARED_FIELDS.published,
    ],
  },
  firmware: {
    key: "firmware",
    metaobjectType: "$app:firmware",
    listField: "title",
    routePath: "/app/content/firmware",
    fields: [
      SHARED_FIELDS.productModel,
      SHARED_FIELDS.category,
      { key: "title", inputType: "text", required: true, placeholderKey: "placeholders.firmware_title" },
      { key: "video_url", inputType: "url" },
      { key: "file_url", inputType: "file", placeholderKey: "placeholders.firmware_file" },
      SHARED_FIELDS.sortOrder,
      SHARED_FIELDS.published,
    ],
  },
  category: {
    key: "category",
    metaobjectType: "$app:category",
    listField: "name",
    routePath: "/app/categories",
    fields: [
      { key: "name", inputType: "text", required: true, placeholderKey: "placeholders.category_name" },
      { key: "description", inputType: "textarea", placeholderKey: "placeholders.category_description" },
      SHARED_FIELDS.sortOrder,
      SHARED_FIELDS.published,
    ],
  },
};

function localizeField(
  field: FieldDefinition,
  t: ReturnType<typeof createTranslator>,
): FieldConfig {
  const label = t(`fields.${field.key}.label`);
  const placeholder =
    field.inputType === "products"
      ? undefined
      : field.placeholderKey
        ? t(field.placeholderKey)
        : t(`fields.${field.key}.placeholder`, {});

  return {
    key: field.key,
    label: label === `fields.${field.key}.label` ? field.key : label,
    inputType: field.inputType,
    required: field.required,
    placeholder:
      placeholder === `fields.${field.key}.placeholder` ||
      placeholder === field.placeholderKey
        ? undefined
        : placeholder || undefined,
  };
}

export function getLocalizedContentType(
  key: ContentTypeKey,
  locale: Locale,
): ContentTypeConfig {
  const definition = CONTENT_TYPE_DEFINITIONS[key];
  const t = createTranslator(locale);

  return {
    key: definition.key,
    metaobjectType: definition.metaobjectType,
    listField: definition.listField,
    routePath: definition.routePath,
    heading: t(`content.${key}.heading`),
    description: t(`content.${key}.description`),
    singularName: t(`content.${key}.singularName`),
    fields: definition.fields.map((field) => {
      const localized = localizeField(field, t);
      if (key === "firmware" && field.key === "file_url") {
        localized.label = t("fields.sop_pdf.label");
      }
      return localized;
    }),
  };
}

export const CONTENT_TYPE_KEYS = Object.keys(
  CONTENT_TYPE_DEFINITIONS,
) as ContentTypeKey[];

/** 内容分类展示顺序 */
export const CONTENT_TAB_KEYS = [
  "video_tutorial",
  "tutorial",
  "troubleshooting",
  "firmware",
  "faq",
  "manual",
] as const satisfies readonly ContentTypeKey[];

/** 仪表盘统计用的内容类型列表（排除 category） */
export const DASHBOARD_CONTENT_TYPE_KEYS = CONTENT_TAB_KEYS;

export function getContentTypeConfig(
  key: string,
  locale: Locale = "zh-CN",
): ContentTypeConfig | null {
  if (!(key in CONTENT_TYPE_DEFINITIONS)) {
    return null;
  }

  return getLocalizedContentType(key as ContentTypeKey, locale);
}

export const TRANSLATABLE_FIELD_KEYS: Record<ContentTypeKey, readonly string[]> = {
  faq: ["question", "answer_html", "category"],
  video_tutorial: ["title", "category", "video_url"],
  tutorial: ["title", "body", "category"],
  troubleshooting: ["title", "body_html", "category"],
  manual: ["title", "category", "file_url"],
  firmware: ["title", "category", "video_url", "file_url"],
  category: ["name", "description"],
};

export function slugifyHandle(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "entry";
}
