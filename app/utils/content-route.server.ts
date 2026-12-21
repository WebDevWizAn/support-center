import type {
  ActionFunctionArgs,
  LoaderFunctionArgs,
} from "react-router";
import { redirect } from "react-router";
import { authenticate } from "../shopify.server";
import {
  getLocalizedContentType,
  type ContentTypeKey,
} from "../models/content-types";
import { loadProductContent } from "./product-content.server";
import { entryIncludesProduct } from "./products.shared";
import { getSessionLocale } from "../i18n/index.server";
import { createTranslator } from "../i18n/translator";
import {
  createMetaobject,
  deleteMetaobject,
  listMetaobjects,
  updateMetaobject,
  updateSortOrders,
} from "../utils/metaobjects.server";
import { listStoreProducts } from "../utils/products.server";

export async function contentLoader(
  { request }: LoaderFunctionArgs,
  contentKey: ContentTypeKey,
) {
  const { admin, session } = await authenticate.admin(request);
  const locale = getSessionLocale(session, request);
  const config = getLocalizedContentType(contentKey, locale);
  const productHandle = new URL(request.url).searchParams.get("product") ?? "";

  if (contentKey !== "category" && !productHandle) {
    throw redirect("/app");
  }

  // 非标签页面时，额外加载标签列表供下拉选择器使用
  const needCategories = contentKey !== "category";
  const categoryConfig = needCategories
    ? getLocalizedContentType("category", locale)
    : null;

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
          entryIncludesProduct(entry.fields.product_model ?? "", product),
        ).length,
      ]),
    );
    const entries =
      groups.find((group) => group.key === contentKey)?.entries ?? [];

    return { config, entries, products, categories, locale, tabCounts };
  }

  const [entries, products, categories] = await Promise.all([
    listMetaobjects(admin, config),
    listStoreProducts(admin),
    categoryConfig ? listMetaobjects(admin, categoryConfig) : Promise.resolve([]),
  ]);

  return {
    config,
    entries,
    products,
    categories,
    locale,
    tabCounts: null as Record<string, number> | null,
  };
}

export async function contentAction(
  { request }: ActionFunctionArgs,
  contentKey: ContentTypeKey,
) {
  const { admin, session } = await authenticate.admin(request);
  const locale = getSessionLocale(session, request);
  const config = getLocalizedContentType(contentKey, locale);
  const t = createTranslator(locale);
  const formData = await request.formData();
  const intent = String(formData.get("intent") ?? "");
  const productHandle = new URL(request.url).searchParams.get("product") ?? "";

  if (
    contentKey !== "category" &&
    productHandle &&
    (intent === "create" || intent === "update")
  ) {
    formData.set("product_model", productHandle);
  }

  try {
    if (intent === "create") {
      await createMetaobject(admin, config, formData, t);
      return { ok: true, message: t("messages.created", { name: config.singularName }) };
    }

    if (intent === "update") {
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

    return { ok: false, message: t("messages.unknownAction") };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : t("messages.somethingWrong");
    return { ok: false, message };
  }
}
