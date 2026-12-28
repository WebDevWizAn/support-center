import type { AdminApiContext } from "@shopify/shopify-app-react-router/server";
import {
  DASHBOARD_CONTENT_TYPE_KEYS,
  getLocalizedContentType,
  TRANSLATABLE_FIELD_KEYS,
  type ContentTypeKey,
} from "../models/content-types";
import { mapCategoryTags } from "./category-tags.shared";
import {
  HELP_CENTER_CATALOG_METAOBJECT_HANDLE,
  HELP_CENTER_CATALOG_METAOBJECT_TYPE,
  type HelpCenterCatalogPayload,
  type HelpCenterCatalogProduct,
} from "./help-center-catalog.server";
import { listMetaobjects, type MetaobjectEntry } from "./metaobjects.server";
import { listSupportProducts } from "./support-products.server";
import type { StoreProduct } from "./products.shared";
import { resolveStorefrontProductHandles } from "./products.shared";
import { richTextToHtml, richTextToPlainText } from "./rich-text.shared";
import type { SiteLanguage } from "./sites.shared";
import {
  applyFieldTranslations,
  loadShopLocales,
  loadTranslationsByResource,
} from "./translations.server";

export interface HelpCenterStorefrontProduct {
  handle: string;
  title: string;
  description: string;
  imageUrl: string;
  url: string;
}

export interface HelpCenterStorefrontEntry {
  type: "faq" | "video" | "tutorial" | "troubleshooting" | "manual" | "firmware";
  typeLabel: string;
  title: string;
  description?: string;
  videoUrl?: string;
  thumbnailUrl?: string;
  fileUrl?: string;
  version?: string;
  compatibleProducts?: string;
  category: string;
  productModel: string;
  sortOrder: number;
  bodyHtml?: string;
  searchText: string;
}

export interface HelpCenterStorefrontPayload {
  products: HelpCenterStorefrontProduct[];
  entries: HelpCenterStorefrontEntry[];
}

const TYPE_LABELS: Record<HelpCenterStorefrontEntry["type"], string> = {
  faq: "FAQs",
  video: "Getting Started",
  tutorial: "Operation & Features",
  troubleshooting: "Troubleshooting",
  manual: "User manual",
  firmware: "Maintenance",
};

const CONTENT_TYPE_TO_ENTRY: Record<
  Exclude<ContentTypeKey, "category">,
  HelpCenterStorefrontEntry["type"]
> = {
  faq: "faq",
  video_tutorial: "video",
  tutorial: "tutorial",
  troubleshooting: "troubleshooting",
  manual: "manual",
  firmware: "firmware",
};

function isPublished(entry: MetaobjectEntry): boolean {
  const value = String(entry.fields.published ?? "")
    .trim()
    .toLowerCase();
  return value === "true" || value === "1";
}

function stripHtml(value: string): string {
  return value.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

function catalogEntryKey(id: string): string {
  const match = String(id).match(/(\d+)(?:\?.*)?$/);
  return match?.[1] ?? id;
}

function languageBase(locale: string): string {
  return locale.toLowerCase().split("-")[0] ?? locale.toLowerCase();
}

async function readGraphql(response: Response) {
  const json = (await response.json()) as {
    data?: Record<string, unknown>;
    errors?: Array<{ message?: string }>;
  };
  if (json.errors?.length) {
    throw new Error(
      json.errors.map((error) => error.message).filter(Boolean).join(", "),
    );
  }
  return json;
}

async function loadCatalogPayload(
  admin: AdminApiContext,
): Promise<HelpCenterCatalogPayload | null> {
  const response = await admin.graphql(
    `#graphql
      query SupportCenterHelpCenterCatalogPayload($handle: MetaobjectHandleInput!) {
        metaobjectByHandle(handle: $handle) {
          payload: field(key: "payload") {
            jsonValue
          }
        }
      }`,
    {
      variables: {
        handle: {
          type: HELP_CENTER_CATALOG_METAOBJECT_TYPE,
          handle: HELP_CENTER_CATALOG_METAOBJECT_HANDLE,
        },
      },
    },
  );
  const json = await readGraphql(response);
  const payload = (
    json.data?.metaobjectByHandle as
      | { payload?: { jsonValue?: unknown } | null }
      | null
      | undefined
  )?.payload?.jsonValue;

  if (!payload || typeof payload !== "object") return null;
  const record = payload as Partial<HelpCenterCatalogPayload>;
  return {
    products: Array.isArray(record.products) ? record.products : [],
    entries:
      record.entries && typeof record.entries === "object" ? record.entries : {},
  };
}

function productSearchText(
  handles: string,
  products: StoreProduct[],
): string {
  return handles
    .split(",")
    .map((handle) => handle.trim())
    .filter(Boolean)
    .map((handle) => {
      const product = products.find(
        (item) => item.handle.toLowerCase() === handle.toLowerCase(),
      );
      return product?.title || handle;
    })
    .join(" ");
}

function replicaProductUrl(handle: string): string {
  return `/products/${handle}`;
}

function toStorefrontProducts(
  catalogProducts: HelpCenterCatalogProduct[],
  products: StoreProduct[],
  rewriteUrls: boolean,
): HelpCenterStorefrontProduct[] {
  if (catalogProducts.length > 0) {
    return catalogProducts
      .filter((item) => item.handle)
      .map((item) => ({
        handle: item.handle,
        title: item.title,
        description: item.description ?? "",
        imageUrl: item.imageUrl ?? "",
        url: rewriteUrls
          ? replicaProductUrl(item.shopifyHandle || item.handle)
          : item.url || replicaProductUrl(item.shopifyHandle || item.handle),
      }));
  }

  return products.map((product) => ({
    handle: product.handle,
    title: product.title,
    description: (product.description ?? "").replace(/\s+/g, " ").trim().slice(0, 220),
    imageUrl: product.imageUrl ?? "",
    url: rewriteUrls
      ? replicaProductUrl(product.shopifyHandle || product.handle)
      : product.onlineStoreUrl ||
        replicaProductUrl(product.shopifyHandle || product.handle),
  }));
}

function entryHandles(
  entry: MetaobjectEntry,
  products: StoreProduct[],
  catalogEntries: Record<string, string>,
): string {
  const mapped = catalogEntries[catalogEntryKey(entry.id)];
  if (mapped) return mapped;
  return resolveStorefrontProductHandles(
    entry.fields,
    products,
    entry.productIds,
  );
}

function htmlBody(primary: string | undefined, fallback: string | undefined): string {
  const source = primary || fallback || "";
  return richTextToHtml(source);
}

function buildEntry(
  contentKey: Exclude<ContentTypeKey, "category">,
  entry: MetaobjectEntry,
  products: StoreProduct[],
  catalogEntries: Record<string, string>,
): HelpCenterStorefrontEntry | null {
  if (!isPublished(entry)) return null;

  const type = CONTENT_TYPE_TO_ENTRY[contentKey];
  const handles = entryHandles(entry, products, catalogEntries);
  const productText = productSearchText(handles, products);
  const category = entry.fields.category ?? "";
  const sortOrder = Number(entry.fields.sort_order || 0);

  if (type === "faq") {
    const title = entry.fields.question ?? "";
    const bodyHtml = htmlBody(entry.fields.answer_html, entry.fields.answer);
    return {
      type,
      typeLabel: TYPE_LABELS[type],
      title,
      category,
      productModel: handles,
      sortOrder,
      bodyHtml,
      searchText: `${title} ${stripHtml(bodyHtml)} ${productText} ${category} ${handles}`,
    };
  }

  if (type === "video") {
    const title = entry.fields.title ?? "";
    const description = entry.fields.description ?? "";
    return {
      type,
      typeLabel: TYPE_LABELS[type],
      title,
      description,
      videoUrl: entry.fields.video_url ?? "",
      thumbnailUrl: entry.fields.thumbnail_url ?? "",
      category,
      productModel: handles,
      sortOrder,
      searchText: `${title} ${stripHtml(description)} ${productText} ${category} ${handles}`,
    };
  }

  if (type === "tutorial") {
    const title = entry.fields.title ?? "";
    const bodyHtml = htmlBody(entry.fields.body, "");
    return {
      type,
      typeLabel: TYPE_LABELS[type],
      title,
      category,
      productModel: handles,
      sortOrder,
      bodyHtml,
      searchText: `${title} ${stripHtml(bodyHtml)} ${productText} ${category} ${handles}`,
    };
  }

  if (type === "troubleshooting") {
    const title = entry.fields.title ?? "";
    const bodyHtml = htmlBody(entry.fields.body_html, entry.fields.body);
    return {
      type,
      typeLabel: TYPE_LABELS[type],
      title,
      category,
      productModel: handles,
      sortOrder,
      bodyHtml,
      searchText: `${title} ${stripHtml(bodyHtml)} ${productText} ${category} ${handles}`,
    };
  }

  if (type === "manual") {
    const title = entry.fields.title ?? "";
    const description = entry.fields.description ?? "";
    return {
      type,
      typeLabel: TYPE_LABELS[type],
      title,
      description,
      fileUrl: entry.fields.file_url ?? "",
      version: entry.fields.version ?? "",
      category,
      productModel: handles,
      sortOrder,
      searchText: `${title} ${stripHtml(description)} ${entry.fields.version ?? ""} ${productText} ${category} ${handles}`,
    };
  }

  const title = entry.fields.title ?? "";
  const bodyHtml = htmlBody(entry.fields.release_notes, "");
  const compatible = entry.fields.compatible_products ?? "";
  return {
    type: "firmware",
    typeLabel: TYPE_LABELS.firmware,
    title,
    version: entry.fields.version ?? "",
    fileUrl: entry.fields.file_url ?? "",
    videoUrl: entry.fields.video_url ?? "",
    compatibleProducts: compatible,
    category,
    productModel: handles,
    sortOrder,
    bodyHtml,
    searchText: `${title} ${entry.fields.version ?? ""} ${richTextToPlainText(entry.fields.release_notes ?? "")} ${stripHtml(compatible)} ${productText} ${handles}`,
  };
}

async function localizeEntries(
  admin: AdminApiContext,
  language: SiteLanguage,
  groups: Array<{ key: ContentTypeKey; entries: MetaobjectEntry[] }>,
  categories: MetaobjectEntry[],
): Promise<{
  groups: Array<{ key: ContentTypeKey; entries: MetaobjectEntry[] }>;
  categories: MetaobjectEntry[];
}> {
  if (language === "en") {
    return { groups, categories };
  }

  const locales = await loadShopLocales(admin);
  const match = locales.find((item) => languageBase(item.locale) === language);
  if (!match) {
    return { groups, categories };
  }

  const resourceIds = new Set(
    [...groups.flatMap((group) => group.entries), ...categories].map(
      (entry) => entry.id,
    ),
  );
  const translations = await loadTranslationsByResource(
    admin,
    match.locale,
    resourceIds,
  );

  const defaultCategoryNames = new Map(
    categories.map((entry) => [entry.id, entry.fields.name ?? ""]),
  );
  const localizedCategories = applyFieldTranslations(
    categories,
    translations,
    TRANSLATABLE_FIELD_KEYS.category,
    "name",
  );
  const translatedCategoryByDefault = new Map<string, string>();
  for (const category of localizedCategories) {
    const defaultName = defaultCategoryNames.get(category.id) ?? "";
    const translatedName = category.fields.name ?? "";
    if (defaultName && translatedName) {
      translatedCategoryByDefault.set(defaultName, translatedName);
    }
  }

  return {
    categories: localizedCategories,
    groups: groups.map((group) => {
      const localized = applyFieldTranslations(
        group.entries,
        translations,
        TRANSLATABLE_FIELD_KEYS[group.key],
        getLocalizedContentType(group.key, "en").listField,
      ).map((entry) => {
        if (translations.get(entry.id)?.category) return entry;
        const mapped = mapCategoryTags(
          entry.fields.category ?? "",
          translatedCategoryByDefault,
        );
        if (mapped === (entry.fields.category ?? "")) return entry;
        return {
          ...entry,
          fields: { ...entry.fields, category: mapped },
        };
      });
      return { key: group.key, entries: localized };
    }),
  };
}

export async function buildHelpCenterStorefrontPayload(
  admin: AdminApiContext,
  language: SiteLanguage,
  options?: { rewriteProductUrls?: boolean },
): Promise<HelpCenterStorefrontPayload> {
  const rewriteProductUrls = Boolean(options?.rewriteProductUrls);
  const [products, catalog, categories, ...groupEntries] = await Promise.all([
    listSupportProducts(admin),
    loadCatalogPayload(admin),
    listMetaobjects(admin, getLocalizedContentType("category", "en")),
    ...DASHBOARD_CONTENT_TYPE_KEYS.map((key) =>
      listMetaobjects(admin, getLocalizedContentType(key, "en")),
    ),
  ]);

  const groups = DASHBOARD_CONTENT_TYPE_KEYS.map((key, index) => ({
    key,
    entries: groupEntries[index] ?? [],
  }));
  const localized = await localizeEntries(admin, language, groups, categories);
  const catalogEntries = catalog?.entries ?? {};
  const entries = localized.groups.flatMap((group) =>
    group.key === "category"
      ? []
      : group.entries
          .map((entry) =>
            buildEntry(
              group.key as Exclude<ContentTypeKey, "category">,
              entry,
              products,
              catalogEntries,
            ),
          )
          .filter((entry): entry is HelpCenterStorefrontEntry => Boolean(entry)),
  );

  entries.sort(
    (left, right) => Number(left.sortOrder || 0) - Number(right.sortOrder || 0),
  );

  return {
    products: toStorefrontProducts(catalog?.products ?? [], products, rewriteProductUrls),
    entries,
  };
}

export async function loadTranslationCompleteness(
  admin: AdminApiContext,
): Promise<Record<"fr" | "de", { translated: number; total: number }>> {
  const [categories, ...groupEntries] = await Promise.all([
    listMetaobjects(admin, getLocalizedContentType("category", "en")),
    ...DASHBOARD_CONTENT_TYPE_KEYS.map((key) =>
      listMetaobjects(admin, getLocalizedContentType(key, "en")),
    ),
  ]);
  const items = [
    ...DASHBOARD_CONTENT_TYPE_KEYS.flatMap((key, index) =>
      (groupEntries[index] ?? [])
        .filter(isPublished)
        .map((entry) => ({
          id: entry.id,
          listField: getLocalizedContentType(key, "en").listField,
        })),
    ),
    ...categories.filter(isPublished).map((entry) => ({
      id: entry.id,
      listField: "name",
    })),
  ];

  const locales = await loadShopLocales(admin);
  const result = {
    fr: { translated: 0, total: items.length },
    de: { translated: 0, total: items.length },
  };

  for (const language of ["fr", "de"] as const) {
    const match = locales.find((item) => languageBase(item.locale) === language);
    if (!match) continue;
    const translations = await loadTranslationsByResource(
      admin,
      match.locale,
      new Set(items.map((item) => item.id)),
    );
    result[language].translated = items.filter((item) =>
      Boolean(translations.get(item.id)?.[item.listField]?.trim()),
    ).length;
  }

  return result;
}
