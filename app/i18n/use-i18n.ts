import { useMemo } from "react";
import { createTranslator } from "./translator";
import type { Locale, Translator } from "./types";

const LOCALE: Locale = "zh-CN";

export function useI18n(): { locale: Locale; t: Translator } {
  const t = useMemo(() => createTranslator(LOCALE), []);

  return { locale: LOCALE, t };
}
