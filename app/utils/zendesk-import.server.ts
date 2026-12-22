import type { AdminApiContext } from "@shopify/shopify-app-react-router/server";
import type { ContentTypeKey } from "../models/content-types";
import { getLocalizedContentType, slugifyHandle } from "../models/content-types";
import { serializeCategoryTags } from "./category-tags.shared";
import { listMetaobjects, upsertMetaobjectFields } from "./metaobjects.server";
import {
  PRODUCT_FIELD_KEY,
  type StoreProduct,
} from "./products.shared";
import {
  loadShopLocales,
  saveContentTranslation,
  type ShopLocale,
} from "./translations.server";
import {
  extractHtmlImageUrls,
  rewriteHtmlImageUrls,
} from "./html-images.shared";
import {
  ensureShopCdnImages,
  loadImportedImageCache,
} from "./shopify-files.server";
import type {
  ZendeskArticle,
  ZendeskHelpCenterSnapshot,
} from "./zendesk.server";

export type ZendeskImportContentKey = Exclude<ContentTypeKey, "category" | "firmware">;

export interface ZendeskPreviewSummary {
  origin: string;
  locale: string;
  locales: string[];
  categoryCount: number;
  sectionCount: number;
  articleCount: number;
  skippedCount: number;
  products: string[];
  counts: Record<ZendeskImportContentKey, number>;
}

export interface ZendeskImportLogItem {
  status: "created" | "updated" | "skipped" | "failed";
  type: string;
  title: string;
  handle: string;
  message?: string;
}

export interface ZendeskImportResult {
  created: number;
  updated: number;
  skipped: number;
  failed: number;
  categoriesCreated: number;
  log: ZendeskImportLogItem[];
}

export interface ZendeskImportBatchResult {
  result: ZendeskImportResult;
  nextOffset: number;
  done: boolean;
  total: number;
}

export const ZENDESK_IMPORT_BATCH_SIZE = 4;

interface MappedEntry {
  contentKey: ZendeskImportContentKey;
  handle: string;
  title: string;
  productName: string;
  category: string;
  sortOrder: number;
  fields: Record<string, string>;
  translations?: Record<string, Record<string, string>>;
}

const IMPORTABLE_KEYS: ZendeskImportContentKey[] = [
  "faq",
  "video_tutorial",
  "tutorial",
  "troubleshooting",
  "manual",
];

const HTML_FIELD_KEYS = ["answer_html", "body", "body_html"] as const;

function decodeHtml(value: string): string {
  return value
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function zendeskHandle(parts: Array<string | number>): string {
  return parts
    .join("-")
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100);
}

export function detectZendeskProductName(categoryName: string): string {
  const trimmed = categoryName.trim();
  const match = trimmed.match(/[-–—:]\s*(.+)$/);
  return (match?.[1] ?? trimmed).trim();
}

function classifyArticle(
  categoryName: string,
  sectionName: string,
): ZendeskImportContentKey {
  const category = categoryName.toLowerCase();
  const section = sectionName.toLowerCase();

  if (category.includes("user manual") || section.includes("user manual")) {
    return "manual";
  }
  if (category.includes("tutorial") || section.includes("video tutorial")) {
    return "video_tutorial";
  }
  if (section.includes("troubleshooting") || category.includes("troubleshooting")) {
    return "troubleshooting";
  }
  if (category.includes("faq")) {
    return "faq";
  }
  return "tutorial";
}

function extractYoutubeId(value: string): string | null {
  const patterns = [
    /youtube(?:-nocookie)?\.com\/embed\/([A-Za-z0-9_-]{6,})/i,
    /youtube\.com\/watch\?[^"'<\s]*v=([A-Za-z0-9_-]{6,})/i,
    /youtu\.be\/([A-Za-z0-9_-]{6,})/i,
  ];

  for (const pattern of patterns) {
    const match = value.match(pattern);
    if (match?.[1]) {
      return match[1];
    }
  }

  return null;
}

function splitVideoTutorial(
  article: ZendeskArticle,
): Array<{ title: string; videoId: string }> {
  const body = article.body ?? "";
  const headingPattern = /<h1\b[^>]*>([\s\S]*?)<\/h1>/gi;
  const headings: Array<{ title: string; index: number; end: number }> = [];
  let match: RegExpExecArray | null;

  while ((match = headingPattern.exec(body))) {
    headings.push({
      title: decodeHtml(match[1] ?? ""),
      index: match.index,
      end: match.index + match[0].length,
    });
  }

  const videos: Array<{ title: string; videoId: string }> = [];

  for (let index = 0; index < headings.length; index += 1) {
    const heading = headings[index];
    const nextStart = headings[index + 1]?.index ?? body.length;
    const chunk = body.slice(heading.end, nextStart);
    const videoId = extractYoutubeId(chunk);
    if (heading.title && videoId) {
      videos.push({ title: heading.title, videoId });
    }
  }

  if (videos.length > 0) {
    return videos;
  }

  const fallbackId = extractYoutubeId(body);
  if (fallbackId) {
    return [{ title: article.title, videoId: fallbackId }];
  }

  return [];
}

function languageFromManualLabel(label: string, url: string): string {
  const source = `${label} ${url}`.toLowerCase();
  if (/\bfr[_-]?ca\b/.test(source) || source.includes("fr-ca")) return "fr-ca";
  if (/\bde\b/.test(source) || source.includes("manual_de") || source.includes("manual-de")) {
    return "de";
  }
  if (/\bfr\b/.test(source) || source.includes("manual_fr") || source.includes("manual-fr")) {
    return "fr";
  }
  if (/\bes\b/.test(source) || source.includes("manual_es") || source.includes("manual-es")) {
    return "es";
  }
  if (/\ben\b/.test(source) || source.includes("manual_en") || source.includes("manual-en")) {
    return "en";
  }
  return "";
}

function extractManualFiles(
  html: string,
): Array<{ label: string; url: string; language: string }> {
  const files: Array<{ label: string; url: string; language: string }> = [];
  const linkPattern = /<a\b[^>]*href="([^"]+\.pdf[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;

  while ((match = linkPattern.exec(html))) {
    const url = match[1]?.replace(/&amp;/g, "&") ?? "";
    const label = decodeHtml(match[2] ?? "");
    if (!url) continue;
    files.push({
      label: label || url,
      url,
      language: languageFromManualLabel(label, url),
    });
  }

  return files;
}

function shouldSkipArticle(article: ZendeskArticle): string | null {
  if (article.draft) return "draft";
  if (!article.title?.trim()) return "missing_title";
  if (article.body == null || !article.body.trim()) return "empty_body";
  return null;
}

function mapSnapshot(snapshot: ZendeskHelpCenterSnapshot): {
  entries: MappedEntry[];
  skipped: ZendeskImportLogItem[];
  products: string[];
} {
  const categories = new Map(snapshot.categories.map((item) => [item.id, item]));
  const sections = new Map(snapshot.sections.map((item) => [item.id, item]));
  const entries: MappedEntry[] = [];
  const skipped: ZendeskImportLogItem[] = [];
  const products = new Set<string>();

  for (const article of snapshot.articles) {
    const skipReason = shouldSkipArticle(article);
    const section = sections.get(article.section_id);
    const category = section ? categories.get(section.category_id) : undefined;
    const categoryName = category?.name ?? "";
    const sectionName = section?.name ?? "";
    const productName = detectZendeskProductName(categoryName);
    if (productName) {
      products.add(productName);
    }

    if (skipReason) {
      skipped.push({
        status: "skipped",
        type: "article",
        title: article.title || String(article.id),
        handle: zendeskHandle(["zd", article.id]),
        message: skipReason,
      });
      continue;
    }

    const contentKey = classifyArticle(categoryName, sectionName);
    const tag = sectionName || categoryName;

    if (contentKey === "video_tutorial") {
      const videos = splitVideoTutorial(article);
      if (videos.length === 0) {
        entries.push({
          contentKey: "tutorial",
          handle: zendeskHandle(["zd", article.id]),
          title: article.title,
          productName,
          category: tag,
          sortOrder: article.position,
          fields: {
            title: article.title,
            body: article.body ?? "",
            category: serializeCategoryTags(tag ? [tag] : []),
            sort_order: String(article.position),
            published: "true",
          },
        });
        continue;
      }

      videos.forEach((video, index) => {
        entries.push({
          contentKey: "video_tutorial",
          handle: zendeskHandle(["zd", article.id, video.videoId, index]),
          title: video.title,
          productName,
          category: tag,
          sortOrder: index,
          fields: {
            title: video.title,
            video_url: `https://www.youtube.com/watch?v=${video.videoId}`,
            category: serializeCategoryTags(tag ? [tag] : []),
            sort_order: String(index),
            published: "true",
          },
        });
      });
      continue;
    }

    if (contentKey === "manual") {
      const files = extractManualFiles(article.body ?? "");
      const primary =
        files.find((file) => file.language === "en") ?? files[0] ?? null;
      if (!primary) {
        skipped.push({
          status: "skipped",
          type: "manual",
          title: article.title,
          handle: zendeskHandle(["zd", article.id]),
          message: "missing_pdf",
        });
        continue;
      }

      const translations: Record<string, Record<string, string>> = {};
      for (const file of files) {
        if (file.language === "de" || file.language === "fr") {
          translations[file.language] = {
            title: file.label || article.title,
            file_url: file.url,
            category: serializeCategoryTags(tag ? [tag] : []),
          };
        }
      }

      entries.push({
        contentKey: "manual",
        handle: zendeskHandle(["zd", article.id]),
        title: primary.label || article.title,
        productName,
        category: tag,
        sortOrder: article.position,
        fields: {
          title: primary.label || article.title,
          file_url: primary.url,
          category: serializeCategoryTags(tag ? [tag] : []),
          sort_order: String(article.position),
          published: "true",
        },
        translations,
      });
      continue;
    }

    if (contentKey === "faq") {
      entries.push({
        contentKey: "faq",
        handle: zendeskHandle(["zd", article.id]),
        title: article.title,
        productName,
        category: tag,
        sortOrder: article.position,
        fields: {
          question: article.title,
          answer_html: article.body ?? "",
          category: serializeCategoryTags(tag ? [tag] : []),
          sort_order: String(article.position),
          published: "true",
        },
      });
      continue;
    }

    if (contentKey === "troubleshooting") {
      entries.push({
        contentKey: "troubleshooting",
        handle: zendeskHandle(["zd", article.id]),
        title: article.title,
        productName,
        category: tag,
        sortOrder: article.position,
        fields: {
          title: article.title,
          body_html: article.body ?? "",
          category: serializeCategoryTags(tag ? [tag] : []),
          sort_order: String(article.position),
          published: "true",
        },
      });
      continue;
    }

    entries.push({
      contentKey: "tutorial",
      handle: zendeskHandle(["zd", article.id]),
      title: article.title,
      productName,
      category: tag,
      sortOrder: article.position,
      fields: {
        title: article.title,
        body: article.body ?? "",
        category: serializeCategoryTags(tag ? [tag] : []),
        sort_order: String(article.position),
        published: "true",
      },
    });
  }

  return {
    entries,
    skipped,
    products: [...products].sort((a, b) => b.length - a.length || a.localeCompare(b)),
  };
}

export function previewZendeskImport(
  snapshot: ZendeskHelpCenterSnapshot,
): ZendeskPreviewSummary {
  const mapped = mapSnapshot(snapshot);
  const counts = Object.fromEntries(
    IMPORTABLE_KEYS.map((key) => [key, 0]),
  ) as Record<ZendeskImportContentKey, number>;

  for (const entry of mapped.entries) {
    counts[entry.contentKey] += 1;
  }

  return {
    origin: snapshot.origin,
    locale: snapshot.locale,
    locales: snapshot.locales,
    categoryCount: snapshot.categories.length,
    sectionCount: snapshot.sections.length,
    articleCount: snapshot.articles.length,
    skippedCount: mapped.skipped.length,
    products: mapped.products,
    counts,
  };
}

function matchProductHandle(
  productName: string,
  products: StoreProduct[],
  productMap: Record<string, string>,
): string {
  const mapped = productMap[productName]?.trim();
  if (mapped) return mapped;

  const needle = productName.trim().toLowerCase();
  const exact = products.find(
    (product) =>
      product.title.trim().toLowerCase() === needle ||
      product.handle.toLowerCase() === needle,
  );
  return exact?.handle ?? "";
}

async function ensureCategories(
  admin: AdminApiContext,
  names: string[],
): Promise<number> {
  const config = getLocalizedContentType("category", "en");
  const existing = await listMetaobjects(admin, config);
  const existingNames = new Set(
    existing.map((entry) => (entry.fields.name ?? "").trim().toLowerCase()),
  );
  let created = 0;

  for (const [index, name] of names.entries()) {
    const normalized = name.trim();
    if (!normalized || existingNames.has(normalized.toLowerCase())) {
      continue;
    }

    const handle = `zd-tag-${slugifyHandle(normalized)}`;
    await upsertMetaobjectFields(admin, config.metaobjectType, handle, [
      { key: "name", value: normalized },
      { key: "description", value: "" },
      { key: "sort_order", value: String(existing.length + index) },
      { key: "published", value: "true" },
    ]);
    existingNames.add(normalized.toLowerCase());
    created += 1;
  }

  return created;
}

async function rewriteEntryImages(
  admin: AdminApiContext,
  entry: MappedEntry,
  origin: string,
  imageCache: Map<string, string>,
): Promise<Record<string, string>> {
  const fields = { ...entry.fields };
  const sourceUrls = HTML_FIELD_KEYS.flatMap((key) =>
    fields[key] ? extractHtmlImageUrls(fields[key], origin) : [],
  );

  if (sourceUrls.length === 0) {
    return fields;
  }

  const urlMap = await ensureShopCdnImages(admin, sourceUrls, imageCache);
  for (const key of HTML_FIELD_KEYS) {
    if (fields[key]) {
      fields[key] = rewriteHtmlImageUrls(fields[key], urlMap, origin);
    }
  }

  return fields;
}

async function writeMappedEntry(
  admin: AdminApiContext,
  entry: MappedEntry,
  products: StoreProduct[],
  productMap: Record<string, string>,
  localeByBase: Map<string, ShopLocale>,
  origin: string,
  imageCache: Map<string, string>,
): Promise<ZendeskImportLogItem> {
  const config = getLocalizedContentType(entry.contentKey, "en");
  const productHandle = matchProductHandle(
    entry.productName,
    products,
    productMap,
  );

  try {
    const rewrittenFields = await rewriteEntryImages(
      admin,
      entry,
      origin,
      imageCache,
    );
    const fields = Object.entries({
      ...rewrittenFields,
      [PRODUCT_FIELD_KEY]: productHandle,
    }).map(([key, value]) => ({ key, value }));

    const result = await upsertMetaobjectFields(
      admin,
      config.metaobjectType,
      entry.handle,
      fields,
    );

    if (entry.translations) {
      for (const [language, values] of Object.entries(entry.translations)) {
        const shopLocale = localeByBase.get(language);
        if (!shopLocale || shopLocale.primary) continue;
        await saveContentTranslation(
          admin,
          result.entry.id,
          shopLocale.locale,
          entry.contentKey,
          values,
        );
      }
    }

    return {
      status: result.created ? "created" : "updated",
      type: entry.contentKey,
      title: entry.title,
      handle: entry.handle,
    };
  } catch (error) {
    return {
      status: "failed",
      type: entry.contentKey,
      title: entry.title,
      handle: entry.handle,
      message: error instanceof Error ? error.message : "import_failed",
    };
  }
}

function summarizeImportLog(
  log: ZendeskImportLogItem[],
  skipped: number,
  categoriesCreated: number,
): ZendeskImportResult {
  return {
    created: log.filter((item) => item.status === "created").length,
    updated: log.filter((item) => item.status === "updated").length,
    skipped,
    failed: log.filter((item) => item.status === "failed").length,
    categoriesCreated,
    log,
  };
}

export async function importZendeskHelpCenterBatch(
  admin: AdminApiContext,
  snapshot: ZendeskHelpCenterSnapshot,
  productMap: Record<string, string>,
  products: StoreProduct[],
  offset: number,
  batchSize = ZENDESK_IMPORT_BATCH_SIZE,
): Promise<ZendeskImportBatchResult> {
  const mapped = mapSnapshot(snapshot);
  const missingProducts = mapped.products.filter(
    (name) => !matchProductHandle(name, products, productMap),
  );

  if (missingProducts.length > 0) {
    throw new Error(`unmapped_products:${missingProducts.join("|")}`);
  }

  const safeOffset = Math.max(0, offset);
  const safeBatchSize = Math.max(1, batchSize);
  let categoriesCreated = 0;

  if (safeOffset === 0) {
    const tagNames = [
      ...new Set(mapped.entries.map((entry) => entry.category).filter(Boolean)),
    ];
    categoriesCreated = await ensureCategories(admin, tagNames);
  }

  const locales = await loadShopLocales(admin);
  const localeByBase = new Map(
    locales.map((locale) => [locale.locale.toLowerCase().split("-")[0], locale]),
  );
  const slice = mapped.entries.slice(safeOffset, safeOffset + safeBatchSize);
  const log: ZendeskImportLogItem[] =
    safeOffset === 0 ? [...mapped.skipped] : [];
  const imageCache = slice.some((entry) =>
    HTML_FIELD_KEYS.some(
      (key) =>
        entry.fields[key] &&
        extractHtmlImageUrls(entry.fields[key], snapshot.origin).length > 0,
    ),
  )
    ? await loadImportedImageCache(admin)
    : new Map<string, string>();

  for (const entry of slice) {
    log.push(
      await writeMappedEntry(
        admin,
        entry,
        products,
        productMap,
        localeByBase,
        snapshot.origin,
        imageCache,
      ),
    );
  }

  const nextOffset = safeOffset + slice.length;

  return {
    result: summarizeImportLog(
      log,
      safeOffset === 0 ? mapped.skipped.length : 0,
      categoriesCreated,
    ),
    nextOffset,
    done: nextOffset >= mapped.entries.length,
    total: mapped.entries.length,
  };
}

export async function importZendeskHelpCenter(
  admin: AdminApiContext,
  snapshot: ZendeskHelpCenterSnapshot,
  productMap: Record<string, string>,
  products: StoreProduct[],
): Promise<ZendeskImportResult> {
  const mapped = mapSnapshot(snapshot);
  const aggregate: ZendeskImportResult = {
    created: 0,
    updated: 0,
    skipped: 0,
    failed: 0,
    categoriesCreated: 0,
    log: [],
  };

  for (
    let offset = 0;
    offset < mapped.entries.length || offset === 0;
    offset += ZENDESK_IMPORT_BATCH_SIZE
  ) {
    const batch = await importZendeskHelpCenterBatch(
      admin,
      snapshot,
      productMap,
      products,
      offset,
    );
    aggregate.created += batch.result.created;
    aggregate.updated += batch.result.updated;
    aggregate.skipped += batch.result.skipped;
    aggregate.failed += batch.result.failed;
    aggregate.categoriesCreated += batch.result.categoriesCreated;
    aggregate.log.push(...batch.result.log);
    if (batch.done) break;
  }

  return aggregate;
}
