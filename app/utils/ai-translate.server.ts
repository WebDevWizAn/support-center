import type { AdminApiContext } from "@shopify/shopify-app-react-router/server";
import {
  getLocalizedContentType,
  TRANSLATABLE_FIELD_KEYS,
  type ContentTypeKey,
} from "../models/content-types";
import { mapCategoryTags, parseCategoryTags } from "./category-tags.shared";
import { listMetaobjects } from "./metaobjects.server";
import {
  isRichTextJson,
  richTextToHtml,
  toRichTextFieldValue,
} from "./rich-text.shared";
import {
  loadShopLocales,
  loadTranslationsByResource,
  saveContentTranslation,
} from "./translations.server";

const WORKERS_AI_MODEL = "@cf/zai-org/glm-4.7-flash";
const OPENAI_MODEL = "gpt-4o-mini";
const URL_FIELD_KEYS = new Set(["video_url", "file_url"]);
const MAX_OUTPUT_TOKENS = 4096;

interface WorkersAiBinding {
  run(model: string, input: Record<string, unknown>): Promise<unknown>;
}

declare global {
  // Cloudflare Worker sets this before the React Router app handles a request.
  // eslint-disable-next-line no-var
  var __SHOPIFY_AI__: WorkersAiBinding | undefined;
}

function languageBase(locale: string): string {
  return locale.toLowerCase().split("-")[0] ?? locale.toLowerCase();
}

function languageName(locale: string): string {
  const base = languageBase(locale);
  if (base === "fr") return "French";
  if (base === "de") return "German";
  if (base === "en") return "English";
  return locale;
}

function looksLikeUrl(value: string): boolean {
  return /^(https?:\/\/|shopify:\/\/|\/)/i.test(value.trim());
}

function sourceForModel(value: string): string {
  return isRichTextJson(value) ? richTextToHtml(value) : value;
}

function restoreTranslatedValue(original: string, translated: string): string {
  if (isRichTextJson(original)) {
    return toRichTextFieldValue(translated);
  }
  return translated;
}

function stringifyFields(value: Record<string, unknown>): Record<string, string> {
  const values: Record<string, string> = {};
  for (const [key, item] of Object.entries(value)) {
    values[key] = typeof item === "string" ? item : String(item ?? "");
  }
  return values;
}

function extractJsonObject(raw: string): Record<string, string> {
  const trimmed = raw.trim();
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start < 0 || end <= start) {
    throw new Error("AI translation did not return JSON.");
  }

  const parsed = JSON.parse(trimmed.slice(start, end + 1)) as Record<
    string,
    unknown
  >;
  return stringifyFields(parsed);
}

function contentToText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => {
      if (typeof part === "string") return part;
      if (part && typeof part === "object" && "text" in part) {
        return String((part as { text?: unknown }).text ?? "");
      }
      return "";
    })
    .join("");
}

function extractTranslatedFields(result: unknown): Record<string, string> {
  if (typeof result === "string") {
    return extractJsonObject(result);
  }
  if (!result || typeof result !== "object") {
    throw new Error("AI translation did not return JSON.");
  }

  const payload = result as {
    response?: unknown;
    result?: { response?: unknown };
    choices?: Array<{ message?: { content?: unknown } }>;
  };

  const candidates: unknown[] = [
    payload.response,
    payload.result?.response,
    payload.choices?.[0]?.message?.content,
  ];

  for (const candidate of candidates) {
    if (candidate == null) continue;
    if (typeof candidate === "string" && candidate.trim()) {
      return extractJsonObject(candidate);
    }
    if (Array.isArray(candidate)) {
      const text = contentToText(candidate);
      if (text.trim()) return extractJsonObject(text);
    }
    if (typeof candidate === "object" && !Array.isArray(candidate)) {
      return stringifyFields(candidate as Record<string, unknown>);
    }
  }

  if (
    Object.values(payload).some((value) => typeof value === "string") &&
    !("choices" in payload)
  ) {
    return stringifyFields(payload as Record<string, unknown>);
  }

  throw new Error("AI translation did not return JSON.");
}

function translationMessages(
  sourceLocale: string,
  targetLocale: string,
  fields: Record<string, string>,
) {
  return [
    {
      role: "system",
      content:
        "You translate help-center content. Return only a JSON object with the same keys. Preserve HTML tags, attributes, URLs, product names, and placeholders. Do not add commentary.",
    },
    {
      role: "user",
      content: JSON.stringify({
        sourceLanguage: languageName(sourceLocale),
        targetLanguage: languageName(targetLocale),
        fields,
      }),
    },
  ];
}

async function runWorkersAi(
  sourceLocale: string,
  targetLocale: string,
  fields: Record<string, string>,
): Promise<Record<string, string>> {
  const ai = globalThis.__SHOPIFY_AI__;
  if (!ai) {
    throw new Error("AI translation is not configured.");
  }

  const input = {
    messages: translationMessages(sourceLocale, targetLocale, fields),
    temperature: 0.2,
    max_tokens: MAX_OUTPUT_TOKENS,
    response_format: { type: "json_object" },
  };

  try {
    return extractTranslatedFields(await ai.run(WORKERS_AI_MODEL, input));
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (!/JSON Mode couldn't be met|did not return JSON|response_format/i.test(message)) {
      throw error;
    }
    const { response_format: _ignored, ...plainInput } = input;
    return extractTranslatedFields(await ai.run(WORKERS_AI_MODEL, plainInput));
  }
}

async function runOpenAi(
  sourceLocale: string,
  targetLocale: string,
  fields: Record<string, string>,
): Promise<Record<string, string>> {
  const apiKey = process.env.OPENAI_API_KEY || process.env.AI_API_KEY;
  if (!apiKey) {
    throw new Error("AI translation is not configured.");
  }

  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: process.env.OPENAI_MODEL || OPENAI_MODEL,
      temperature: 0.2,
      max_tokens: MAX_OUTPUT_TOKENS,
      response_format: { type: "json_object" },
      messages: translationMessages(sourceLocale, targetLocale, fields),
    }),
  });

  if (!response.ok) {
    throw new Error(`AI translation failed (${response.status}).`);
  }

  return extractTranslatedFields(await response.json());
}

async function translateFields(
  sourceLocale: string,
  targetLocale: string,
  fields: Record<string, string>,
): Promise<Record<string, string>> {
  if (Object.keys(fields).length === 0) {
    return {};
  }

  if (globalThis.__SHOPIFY_AI__) {
    try {
      return await runWorkersAi(sourceLocale, targetLocale, fields);
    } catch (error) {
      if (process.env.OPENAI_API_KEY || process.env.AI_API_KEY) {
        return runOpenAi(sourceLocale, targetLocale, fields);
      }
      throw error;
    }
  }
  return runOpenAi(sourceLocale, targetLocale, fields);
}

async function loadCategoryTranslationMap(
  admin: AdminApiContext,
  locale: string,
): Promise<Map<string, string>> {
  const categoryConfig = getLocalizedContentType("category", "zh-CN");
  const categories = await listMetaobjects(admin, categoryConfig);
  const translations = await loadTranslationsByResource(
    admin,
    locale,
    new Set(categories.map((entry) => entry.id)),
  );
  const translatedByDefault = new Map<string, string>();

  for (const category of categories) {
    const defaultName = category.fields.name?.trim() ?? "";
    const translatedName = translations.get(category.id)?.name?.trim() ?? "";
    if (defaultName && translatedName) {
      translatedByDefault.set(defaultName, translatedName);
    }
  }

  return translatedByDefault;
}

export async function translateContentEntry(
  admin: AdminApiContext,
  contentKey: ContentTypeKey,
  resourceId: string,
  targetLocale: string,
): Promise<Record<string, string>> {
  const locales = await loadShopLocales(admin);
  const primary = locales.find((item) => item.primary);
  const sourceLocale = primary?.locale ?? "en";
  const config = getLocalizedContentType(contentKey, "zh-CN");
  const entries = await listMetaobjects(admin, config);
  const entry = entries.find((item) => item.id === resourceId);
  if (!entry) {
    throw new Error("missing_entry");
  }

  const translated: Record<string, string> = {};
  const pending: Record<string, string> = {};
  const originals: Record<string, string> = {};
  const categoryMap =
    contentKey === "category"
      ? new Map<string, string>()
      : await loadCategoryTranslationMap(admin, targetLocale);

  for (const key of TRANSLATABLE_FIELD_KEYS[contentKey]) {
    const source = (entry.fields[key] ?? "").trim();
    originals[key] = source;
    if (!source) {
      translated[key] = "";
      continue;
    }

    if (URL_FIELD_KEYS.has(key) || looksLikeUrl(source)) {
      translated[key] = source;
      continue;
    }

    if (key === "category" && categoryMap.size > 0) {
      const tags = parseCategoryTags(source);
      if (tags.length > 0 && tags.every((tag) => categoryMap.has(tag))) {
        translated[key] = mapCategoryTags(source, categoryMap);
        continue;
      }
    }

    pending[key] = sourceForModel(source);
  }

  const aiValues = await translateFields(sourceLocale, targetLocale, pending);
  for (const key of Object.keys(pending)) {
    const nextValue = (aiValues[key] ?? pending[key]).trim();
    translated[key] = restoreTranslatedValue(originals[key] ?? "", nextValue);
  }

  if (contentKey !== "category" && translated.category && categoryMap.size > 0) {
    translated.category = mapCategoryTags(translated.category, categoryMap);
  }

  return translated;
}

export async function translateAndSaveContentEntry(
  admin: AdminApiContext,
  contentKey: ContentTypeKey,
  resourceId: string,
  targetLocale: string,
): Promise<Record<string, string>> {
  const values = await translateContentEntry(
    admin,
    contentKey,
    resourceId,
    targetLocale,
  );
  await saveContentTranslation(
    admin,
    resourceId,
    targetLocale,
    contentKey,
    values,
  );
  return values;
}
