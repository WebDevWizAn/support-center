import type {
  ActionFunctionArgs,
  LoaderFunctionArgs,
} from "react-router";
import { authenticate } from "../shopify.server";
import {
  getLocalizedContentType,
  type ContentTypeKey,
} from "../models/content-types.server";
import { getSessionLocale } from "../i18n/index.server";
import { createTranslator } from "../i18n/translator";
import {
  createMetaobject,
  deleteMetaobject,
  listMetaobjects,
  updateMetaobject,
} from "../utils/metaobjects.server";
import { listStoreProducts } from "../utils/products.server";

export async function contentLoader(
  { request }: LoaderFunctionArgs,
  contentKey: ContentTypeKey,
) {
  const { admin, session } = await authenticate.admin(request);
  const locale = getSessionLocale(session, request);
  const config = getLocalizedContentType(contentKey, locale);
  const [entries, products] = await Promise.all([
    listMetaobjects(admin, config),
    listStoreProducts(admin),
  ]);

  return {
    config,
    entries,
    products,
    locale,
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

    return { ok: false, message: t("messages.unknownAction") };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : t("messages.somethingWrong");
    return { ok: false, message };
  }
}
