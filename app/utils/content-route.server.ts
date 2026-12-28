import type {
  ActionFunctionArgs,
  LoaderFunctionArgs,
} from "react-router";
import { authenticate } from "../shopify.server";
import { rejectReplicaWrite } from "./content-access.server";
import { isContentShop } from "./sites.shared";
import {
  getLocalizedContentType,
  TRANSLATABLE_FIELD_KEYS,
  type ContentTypeKey,
} from "../models/content-types";
import { loadProductContent } from "./product-content.server";
import {
  entryIncludesProduct,
  PRODUCT_FIELD_KEY,
  productAssociationValue,
} from "./products.shared";
import { getSessionLocale } from "../i18n/index.server";
import { createTranslator } from "../i18n/translator";
import {
  createMetaobject,
  deleteMetaobject,
  listMetaobjects,
  updateMetaobject,
  updateSortOrders,
} from "../utils/metaobjects.server";
import { listSupportProducts } from "../utils/support-products.server";
import {
  buildContentLanguages,
  loadShopLocales,
  resolveSelectedLanguage,
  saveContentTranslation,
} from "./translations.server";
import {
  translateAndSaveContentEntry,
  translateContentEntry,
} from "./ai-translate.server";

function isYoutubeUrl(value: string): boolean {
  return /(?:youtube\.com\/(?:watch\?v=|embed\/)|youtu\.be\/)[^&?/]+/.test(value);
}

export async function contentLoader(
  { request }: LoaderFunctionArgs,
  contentKey: ContentTypeKey,
) {
  const { admin, session, redirect } = await authenticate.admin(request);
  if (!isContentShop(session.shop)) {
    throw redirect("/app");
  }
  const locale = getSessionLocale(session, request);
  const config = getLocalizedContentType(contentKey, locale);
  const url = new URL(request.url);
  const productHandle = url.searchParams.get("product") ?? "";
  const requestedLang = url.searchParams.get("lang");

  if (contentKey !== "category" && !productHandle) {
    throw redirect("/app");
  }

  if (requestedLang && requestedLang !== "primary") {
    const params = new URLSearchParams();
    if (productHandle) params.set("product", productHandle);
    params.set("type", contentKey);
    throw redirect(
      `/app/translations/${requestedLang}${params.toString() ? `?${params.toString()}` : ""}`,
    );
  }

  const needCategories = contentKey !== "category";
  const categoryConfig = needCategories
    ? getLocalizedContentType("category", locale)
    : null;

  const contentLanguages = buildContentLanguages([]);
  const selectedLanguage = contentLanguages[0];
  const translationError: string | null = null;

  const loadEntries = async () => {
    if (productHandle && contentKey !== "category") {
      const [{ products, groups }, categories] = await Promise.all([
        loadProductContent(admin, locale),
        categoryConfig ? listMetaobjects(admin, categoryConfig) : Promise.resolve([]),
      ]);
      const product = products.find((item) => item.handle === productHandle) ?? {
        id: "",
        title: productHandle,
        handle: productHandle,
      };
      const tabCounts = Object.fromEntries(
        groups.map((group) => [
          group.key,
          group.entries.filter((entry) =>
            entryIncludesProduct(productAssociationValue(entry.fields), product),
          ).length,
        ]),
      );
      const entries =
        groups.find((group) => group.key === contentKey)?.entries ?? [];

      return { entries, products, categories, tabCounts };
    }

    const [entries, products, categories] = await Promise.all([
      listMetaobjects(admin, config),
      listSupportProducts(admin),
      categoryConfig ? listMetaobjects(admin, categoryConfig) : Promise.resolve([]),
    ]);

    return {
      entries,
      products,
      categories,
      tabCounts: null as Record<string, number> | null,
    };
  };

  const loaded = await loadEntries();
  const { entries, categories } = loaded;

  return {
    config,
    entries,
    products: loaded.products,
    categories,
    locale,
    tabCounts: loaded.tabCounts,
    contentLanguages,
    selectedLanguage,
    translationError,
  };
}

export async function contentAction(
  { request }: ActionFunctionArgs,
  contentKey: ContentTypeKey,
) {
  const { admin, session, redirect } = await authenticate.admin(request);
  rejectReplicaWrite(session.shop, redirect);
  const locale = getSessionLocale(session, request);
  const config = getLocalizedContentType(contentKey, locale);
  const t = createTranslator(locale);
  const formData = await request.formData();
  const intent = String(formData.get("intent") ?? "");
  const productHandle = new URL(request.url).searchParams.get("product") ?? "";
  const contentLocale = String(formData.get("contentLocale") ?? "primary");

  if (
    contentKey !== "category" &&
    productHandle &&
    (intent === "create" || intent === "update")
  ) {
    formData.set(PRODUCT_FIELD_KEY, productHandle);
  }

  try {
    const shopLocales = await loadShopLocales(admin).catch(() => []);
    const selectedLanguage = resolveSelectedLanguage(
      contentLocale,
      buildContentLanguages(shopLocales),
    );

    if (intent === "create") {
      if (!selectedLanguage.primary) {
        return { ok: false, message: t("messages.createInDefaultLanguage") };
      }
      await createMetaobject(admin, config, formData, t);
      return { ok: true, message: t("messages.created", { name: config.singularName }) };
    }

    if (intent === "update") {
      if (!selectedLanguage.primary) {
        if (!selectedLanguage.available) {
          return { ok: false, message: t("messages.localeUnavailable") };
        }

        const id = String(formData.get("id") ?? "");
        if (!id) {
          throw new Error(t("messages.missingEntryId"));
        }

        const values: Record<string, string> = {};
        for (const key of TRANSLATABLE_FIELD_KEYS[contentKey]) {
          const raw = formData.get(key);
          values[key] = typeof raw === "string" ? raw.trim() : "";
        }

        const videoUrl = values.video_url ?? "";
        if (videoUrl && !isYoutubeUrl(videoUrl)) {
          throw new Error(t("messages.youtubeRequired"));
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

      await updateMetaobject(admin, config, formData, t);
      return { ok: true, message: t("messages.updated", { name: config.singularName }) };
    }

    if (intent === "delete") {
      await deleteMetaobject(admin, formData, t);
      return { ok: true, message: t("messages.deleted", { name: config.singularName }) };
    }

    if (intent === "reorder") {
      const ids = JSON.parse(String(formData.get("ids") ?? "[]")) as string[];
      await updateSortOrders(admin, ids);
      return { ok: true, message: t("messages.reordered") };
    }

    if (intent === "ai-translate" || intent === "ai-translate-save") {
      if (selectedLanguage.primary) {
        return { ok: false, message: t("messages.aiTranslateNeedLanguage") };
      }
      if (!selectedLanguage.available) {
        return { ok: false, message: t("messages.localeUnavailable") };
      }

      const id = String(formData.get("id") ?? "");
      if (!id) {
        throw new Error(t("messages.missingEntryId"));
      }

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
