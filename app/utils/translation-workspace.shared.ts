import type { ContentTypeKey } from "../models/content-types";

export type TranslationStatus = "translated" | "untranslated" | "outdated";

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
  published: boolean;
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
