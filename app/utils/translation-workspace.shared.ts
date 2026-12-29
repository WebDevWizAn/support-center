import {
  CONTENT_TAB_KEYS,
  type ContentTypeKey,
} from "../models/content-types";
import { isRichTextJson, richTextToPlainText } from "./rich-text.shared";

export const TRANSLATION_TAB_KEYS = [
  "category",
  ...CONTENT_TAB_KEYS,
] as const satisfies readonly ContentTypeKey[];

export const DEFAULT_TRANSLATION_TAB: ContentTypeKey = TRANSLATION_TAB_KEYS[0];

export type TranslationStatus =
  | "translated"
  | "partial"
  | "untranslated"
  | "outdated";

function fieldHasContent(value: string | undefined): boolean {
  const raw = String(value ?? "").trim();
  if (!raw) return false;

  if (isRichTextJson(raw)) {
    if (richTextToPlainText(raw).trim()) return true;
    return /"type"\s*:\s*"(image|video|link)"/.test(raw) || /"url"\s*:/.test(raw);
  }

  if (/<(img|video|iframe|a)\b/i.test(raw) || /https?:\/\//i.test(raw)) {
    return true;
  }

  const text = raw
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  return Boolean(text);
}

export function resolveTranslationStatus(
  source: Record<string, string>,
  translation: Record<string, string>,
  keys: readonly string[],
  outdatedKeys: readonly string[] = [],
): TranslationStatus {
  const required = keys.filter((key) => fieldHasContent(source[key]));
  const translatedCount = required.filter((key) =>
    fieldHasContent(translation[key]),
  ).length;

  if (translatedCount === 0) return "untranslated";
  if (outdatedKeys.length > 0) return "outdated";
  if (translatedCount < required.length) return "partial";
  return "translated";
}

export interface TranslationResourceSummary {
  key: ContentTypeKey;
  heading: string;
  translated: number;
  outdated: number;
  total: number;
}

export interface TranslationLanguageCard {
  code: string;
  base: string;
  label: string;
  available: boolean;
  translated: number;
  outdated: number;
  total: number;
  resources: TranslationResourceSummary[];
}

export interface TranslationWorkspaceEntry {
  id: string;
  title: string;
  productLabel: string;
  status: TranslationStatus;
  source: Record<string, string>;
  translation: Record<string, string>;
  outdatedKeys: string[];
}
