import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import {
  CONTENT_TYPE_KEYS,
  getLocalizedContentType,
  TRANSLATABLE_FIELD_KEYS,
  type ContentTypeKey,
} from "../models/content-types";
import {
  authenticateContentShop,
  rejectReplicaWrite,
} from "./content-access.server";
import { getSessionLocale } from "../i18n/index.server";
import { createTranslator } from "../i18n/translator";
import { listMetaobjects, type MetaobjectEntry } from "./metaobjects.server";
import { listSupportProducts } from "./support-products.server";
import type { StoreProduct } from "./products.shared";
import {
  entryIncludesProduct,
  productAssociationValue,
} from "./products.shared";
import { toRichTextFieldValue } from "./rich-text.shared";
import {
  translateAndSaveContentEntry,
  translateContentEntry,
} from "./ai-translate.server";
import {
  buildContentLanguages,
  languageBase,
  loadShopLocales,
  loadTranslationRecords,
  resolveSelectedLanguage,
  saveContentTranslation,
  type ResourceTranslationRecord,
} from "./translations.server";
import type {
  TranslationLanguageCard,
  TranslationStatus,
  TranslationWorkspaceEntry,
} from "./translation-workspace.shared";

export type {
  TranslationLanguageCard,
  TranslationResourceSummary,
  TranslationStatus,
  TranslationWorkspaceEntry,
} from "./translation-workspace.shared";

function isContentTypeKey(value: string): value is ContentTypeKey {
  return (CONTENT_TYPE_KEYS as readonly string[]).includes(value);
}

function entryStatus(
  entry: MetaobjectEntry,
  record: ResourceTranslationRecord | undefined,
  listField: string,
): TranslationStatus {
  const translatedTitle = record?.fields[listField]?.trim() ?? "";
  if (!translatedTitle) return "untranslated";
  if ((record?.outdatedKeys.length ?? 0) > 0) return "outdated";
  return "translated";
}

function countStatuses(
  entries: MetaobjectEntry[],
  records: Map<string, ResourceTranslationRecord>,
  listField: string,
) {
  let translated = 0;
  let outdated = 0;
  for (const entry of entries) {
    const status = entryStatus(entry, records.get(entry.id), listField);
    if (status === "translated") translated += 1;
    if (status === "outdated") outdated += 1;
  }
  return { translated, outdated, total: entries.length };
}

async function loadAllContent(admin: Parameters<typeof listMetaobjects>[0], locale: "en" | "zh-CN") {
  const groups = await Promise.all(
    CONTENT_TYPE_KEYS.map(async (key) => {
      const config = getLocalizedContentType(key, locale);
      const entries = await listMetaobjects(admin, config);
      return { key, config, entries };
    }),
  );
  return groups;
}

export async function loadTranslationOverview(
  admin: Parameters<typeof listMetaobjects>[0],
  locale: "en" | "zh-CN",
): Promise<{
  defaultLanguage: string;
  languages: TranslationLanguageCard[];
}> {
  const [locales, groups] = await Promise.all([
    loadShopLocales(admin),
    loadAllContent(admin, locale),
  ]);
  const languages = buildContentLanguages(locales).filter((item) => !item.primary);
  const defaultLanguage =
    locales.find((item) => item.primary)?.name ?? "English";
  const allIds = new Set(groups.flatMap((group) => group.entries.map((entry) => entry.id)));

  const cards: TranslationLanguageCard[] = [];
  for (const language of languages) {
    const records = language.available
      ? await loadTranslationRecords(admin, language.code, allIds)
      : new Map<string, ResourceTranslationRecord>();
    const resources = groups.map((group) => {
      const counts = countStatuses(group.entries, records, group.config.listField);
      return {
        key: group.key,
        heading: group.config.heading,
        ...counts,
      };
    });
    cards.push({
      code: language.code,
      base: languageBase(language.code),
      label: language.label,
      available: language.available,
      published: language.published,
      translated: resources.reduce((sum, item) => sum + item.translated, 0),
      outdated: resources.reduce((sum, item) => sum + item.outdated, 0),
      total: resources.reduce((sum, item) => sum + item.total, 0),
      resources,
    });
  }

  return { defaultLanguage, languages: cards };
}

export async function translationOverviewLoader({ request }: LoaderFunctionArgs) {
  const { admin, session } = await authenticateContentShop(request);
  const locale = getSessionLocale(session, request);
  return loadTranslationOverview(admin, locale);
}

export async function translationWorkspaceLoader({
  request,
  params,
}: LoaderFunctionArgs) {
  const { admin, session, redirect } = await authenticateContentShop(request);
  const locale = getSessionLocale(session, request);
  const requested = String(params.locale ?? "");
  const url = new URL(request.url);
  const locales = await loadShopLocales(admin);
  const languages = buildContentLanguages(locales);
  const selectedLanguage = resolveSelectedLanguage(requested, languages);

  if (selectedLanguage.primary) {
    throw redirect("/app/translations");
  }

  const requestedType = url.searchParams.get("type") ?? "faq";
  const contentKey: ContentTypeKey = isContentTypeKey(requestedType)
    ? requestedType
    : "faq";
  const productHandle = url.searchParams.get("product") ?? "";
  const selectedId = url.searchParams.get("id") ?? "";
  const config = getLocalizedContentType(contentKey, locale);
  const categoryConfig = getLocalizedContentType("category", locale);

  const [entries, categories, products] = await Promise.all([
    listMetaobjects(admin, config),
    contentKey === "category"
      ? Promise.resolve([] as MetaobjectEntry[])
      : listMetaobjects(admin, categoryConfig),
    contentKey === "category"
      ? Promise.resolve([] as StoreProduct[])
      : listSupportProducts(admin),
  ]);

  const product = products.find((item) => item.handle === productHandle);
  const visibleEntries =
    productHandle && contentKey !== "category"
      ? entries.filter((entry) =>
          entryIncludesProduct(
            productAssociationValue(entry.fields),
            product ?? { handle: productHandle, title: productHandle },
          ),
        )
      : entries;

  const resourceIds = new Set(
    [...visibleEntries, ...categories].map((entry) => entry.id),
  );
  const records = selectedLanguage.available
    ? await loadTranslationRecords(admin, selectedLanguage.code, resourceIds)
    : new Map<string, ResourceTranslationRecord>();

  const workspaceEntries: TranslationWorkspaceEntry[] = visibleEntries.map(
    (entry) => {
      const record = records.get(entry.id);
      return {
        id: entry.id,
        title: entry.fields[config.listField] ?? entry.handle,
        productLabel: entry.fields.products ?? "",
        status: entryStatus(entry, record, config.listField),
        source: entry.fields,
        translation: record?.fields ?? {},
        outdatedKeys: record?.outdatedKeys ?? [],
      };
    },
  );

  const selectedEntry =
    workspaceEntries.find((entry) => entry.id === selectedId) ?? null;

  const tagOptions = categories
    .filter((category) => category.fields.published === "true")
    .map((category) => {
      const source = category.fields.name?.trim() ?? "";
      const translated = records.get(category.id)?.fields.name?.trim() ?? "";
      return {
        source,
        translated: translated || source,
      };
    })
    .filter((option) => option.source);

  return {
    locale,
    contentKey,
    config,
    languages: languages.filter((item) => !item.primary),
    selectedLanguage,
    defaultLanguage: languages[0]?.label ?? "默认语言",
    products,
    productHandle,
    productTitle: product?.title ?? productHandle,
    entries: workspaceEntries,
    selectedEntry,
    tagOptions,
    unpublished: selectedLanguage.available && !selectedLanguage.published,
  };
}

export async function translationWorkspaceAction({
  request,
  params,
}: ActionFunctionArgs) {
  const { admin, session, redirect } = await authenticateContentShop(request);
  rejectReplicaWrite(session.shop, redirect);
  const locale = getSessionLocale(session, request);
  const t = createTranslator(locale);
  const formData = await request.formData();
  const intent = String(formData.get("intent") ?? "");
  const requested = String(params.locale ?? "");
  const locales = await loadShopLocales(admin).catch(() => []);
  const selectedLanguage = resolveSelectedLanguage(
    requested,
    buildContentLanguages(locales),
  );
  const contentKeyRaw = String(formData.get("contentKey") ?? "");
  const contentKey: ContentTypeKey = isContentTypeKey(contentKeyRaw)
    ? contentKeyRaw
    : "faq";

  if (selectedLanguage.primary || !selectedLanguage.available) {
    return { ok: false, message: t("messages.localeUnavailable") };
  }

  try {
    if (intent === "save") {
      const id = String(formData.get("id") ?? "");
      if (!id) throw new Error(t("messages.missingEntryId"));
      const values: Record<string, string> = {};
      const config = getLocalizedContentType(contentKey, locale);
      for (const key of TRANSLATABLE_FIELD_KEYS[contentKey]) {
        const raw = formData.get(key);
        const value = typeof raw === "string" ? raw.trim() : "";
        const field = config.fields.find((item) => item.key === key);
        values[key] =
          field?.inputType === "html" || field?.inputType === "richtext"
            ? toRichTextFieldValue(value)
            : value;
      }
      await saveContentTranslation(
        admin,
        id,
        selectedLanguage.code,
        contentKey,
        values,
      );
      return { ok: true, message: t("messages.translationSaved") };
    }

    if (intent === "ai-translate" || intent === "ai-translate-save") {
      const id = String(formData.get("id") ?? "");
      if (!id) throw new Error(t("messages.missingEntryId"));
      if (intent === "ai-translate-save") {
        await translateAndSaveContentEntry(
          admin,
          contentKey,
          id,
          selectedLanguage.code,
        );
        return { ok: true, message: t("messages.aiTranslateSaved") };
      }
      const translatedValues = await translateContentEntry(
        admin,
        contentKey,
        id,
        selectedLanguage.code,
      );
      return {
        ok: true,
        keepOpen: true,
        translatedValues,
        message: t("messages.aiTranslateReady"),
      };
    }

    return { ok: false, message: t("messages.unknownAction") };
  } catch (error) {
    const raw = error instanceof Error ? error.message : "";
    const message =
      raw === "missing_entry"
        ? t("messages.missingEntryId")
        : raw === "AI translation is not configured."
          ? t("messages.aiTranslateNotConfigured")
          : raw || t("messages.somethingWrong");
    return { ok: false, message };
  }
}

