import { useMemo } from "react";
import { useRouteLoaderData } from "react-router";
import { createTranslator } from "./translator";
import type { Locale, Translator } from "./types";

type AppLoaderData = {
  locale: Locale;
};

export function useI18n(): { locale: Locale; t: Translator } {
  const data = useRouteLoaderData("routes/app") as AppLoaderData | undefined;
  const locale = data?.locale ?? "en";

  const t = useMemo(() => createTranslator(locale), [locale]);

  return { locale, t };
}
