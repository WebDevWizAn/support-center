import type { AdminApiContext } from "@shopify/shopify-app-react-router/server";
import {
  getLocalizedContentType,
  TRANSLATABLE_FIELD_KEYS,
  type ContentTypeKey,
} from "../models/content-types";
import { mapCategoryTags, parseCategoryTags } from "./category-tags.shared";
import {
  protectHtmlMedia,
  restoreHtmlMediaFromSource,
  restoreProtectedHtmlMedia,
} from "./html-images.shared";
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
const MAX_OUTPUT_TOKENS = 8192;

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
    if (typeof item === "string") {
      values[key] = item;
    } else if (item == null) {
      values[key] = "";
    }
  }
  return values;
}

function stripModelWrappers(raw: string): string {
  return raw
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/```(?:json)?/gi, "")
    .trim();
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function flattenTranslatedObject(
  value: Record<string, unknown>,
  expectedKeys: string[],
): Record<string, string> | null {
  const nested = asRecord(value.fields);
  const nestedHasExpected =
    nested &&
    (expectedKeys.length === 0
      ? Object.values(nested).some((item) => typeof item === "string")
      : expectedKeys.some((key) => key in nested));
  const source = nestedHasExpected ? nested : value;
  const values = stringifyFields(source);
  if (
    expectedKeys.length > 0 &&
    !expectedKeys.some((key) => typeof values[key] === "string")
  ) {
    return null;
  }
  return values;
}

function extractJsonObject(
  raw: string,
  expectedKeys: string[],
): Record<string, string> | null {
  const trimmed = stripModelWrappers(raw);
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start < 0 || end <= start) return null;

  try {
    const parsed = JSON.parse(trimmed.slice(start, end + 1)) as unknown;
    const record = asRecord(parsed);
    return record ? flattenTranslatedObject(record, expectedKeys) : null;
  } catch {
    return null;
  }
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

function unwrapAiPayload(result: unknown): unknown {
  const record = asRecord(result);
  if (!record) return result;
  if (record.result && typeof record.result === "object") return record.result;
  return record;
}

function collectCandidateTexts(result: unknown): unknown[] {
  if (typeof result === "string") return [result];
  const payload = asRecord(unwrapAiPayload(result));
  if (!payload) return [];

  const choice = Array.isArray(payload.choices) ? payload.choices[0] : null;
  const message = asRecord(asRecord(choice)?.message);
  return [
    payload.response,
    message?.content,
    message?.reasoning_content,
    message?.reasoning,
    payload.reasoning_content,
    payload.reasoning,
  ];
}

function extractTranslatedFields(
  result: unknown,
  expectedKeys: string[] = [],
): Record<string, string> {
  for (const candidate of collectCandidateTexts(result)) {
    if (candidate == null) continue;
    if (typeof candidate === "string" && candidate.trim()) {
      const parsed = extractJsonObject(candidate, expectedKeys);
      if (parsed) return parsed;
    }
    if (Array.isArray(candidate)) {
      const parsed = extractJsonObject(contentToText(candidate), expectedKeys);
      if (parsed) return parsed;
    }
    const record = asRecord(candidate);
    if (record) {
      const parsed = flattenTranslatedObject(record, expectedKeys);
      if (parsed) return parsed;
    }
  }

  const payload = asRecord(unwrapAiPayload(result));
  if (payload && !("choices" in payload) && !("id" in payload)) {
    const parsed = flattenTranslatedObject(payload, expectedKeys);
    if (parsed) return parsed;
  }

  throw new Error("AI translation did not return JSON.");
}

function translationMessages(
  sourceLocale: string,
  targetLocale: string,
  fields: Record<string, string>,
) {
  const keys = Object.keys(fields);
  return [
    {
      role: "system",
      content: `You translate help-center content from ${languageName(sourceLocale)} to ${languageName(targetLocale)}. Translate every value, including titles. Keep brand and product names unchanged. Return only a JSON object with exactly these keys: ${keys.join(", ")}. Preserve HTML tags, attributes, URLs, and placeholders. Keep table, figure, thead, tbody, tr, th, and td structure unchanged and translate only the cell text. Keep every [[HC_MEDIA_n]] placeholder exactly unchanged. Do not wrap the result in sourceLanguage, targetLanguage, or fields. Do not add commentary.`,
    },
    {
      role: "user",
      content: JSON.stringify(fields),
    },
  ];
}

function jsonSchemaForFields(fields: Record<string, string>) {
  const keys = Object.keys(fields);
  return {
    type: "json_schema" as const,
    json_schema: {
      name: "translated_fields",
      strict: true,
      schema: {
        type: "object",
        properties: Object.fromEntries(
          keys.map((key) => [key, { type: "string" }]),
        ),
        required: keys,
        additionalProperties: false,
      },
    },
  };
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

  const expectedKeys = Object.keys(fields);
  const baseInput = {
    messages: translationMessages(sourceLocale, targetLocale, fields),
    temperature: 0.2,
    max_completion_tokens: MAX_OUTPUT_TOKENS,
    chat_template_kwargs: { enable_thinking: false },
  };
  const attempts: Record<string, unknown>[] = [
    { ...baseInput, response_format: jsonSchemaForFields(fields) },
    { ...baseInput, response_format: { type: "json_object" } },
    baseInput,
  ];

  let lastError: unknown;
  for (const input of attempts) {
    try {
      return extractTranslatedFields(
        await ai.run(WORKERS_AI_MODEL, input),
        expectedKeys,
      );
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("AI translation did not return JSON.");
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

  return extractTranslatedFields(await response.json(), Object.keys(fields));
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

  const mediaByKey: Record<string, string[]> = {};
  const modelFields: Record<string, string> = {};
  for (const [key, value] of Object.entries(pending)) {
    const protectedMedia = protectHtmlMedia(value);
    mediaByKey[key] = protectedMedia.media;
    modelFields[key] = protectedMedia.html;
  }

  const aiValues = await translateFields(sourceLocale, targetLocale, modelFields);
  for (const key of Object.keys(pending)) {
    const nextValue = (aiValues[key] ?? modelFields[key] ?? pending[key]).trim();
    const restoredMedia = restoreHtmlMediaFromSource(
      pending[key] ?? "",
      restoreProtectedHtmlMedia(nextValue, mediaByKey[key] ?? []),
    );
    translated[key] = restoreTranslatedValue(originals[key] ?? "", restoredMedia);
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
