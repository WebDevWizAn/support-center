import { createTranslator, getMessages } from "./translator";
import type { Locale } from "./types";

export type { Locale, MessageTree, Translator } from "./types";
export { createTranslator, getMessages } from "./translator";

export function resolveLocale(input?: string | null): Locale {
  if (!input) return "en";

  const normalized = input.toLowerCase();
  if (normalized.startsWith("zh")) return "zh-CN";

  return "en";
}

export function getLocaleFromRequest(request: Request): Locale {
  const acceptLanguage = request.headers.get("Accept-Language");
  if (!acceptLanguage) return "en";

  const primary = acceptLanguage.split(",")[0]?.trim();
  return resolveLocale(primary);
}

export function getTranslatorForLocale(locale: Locale) {
  return createTranslator(locale);
}

export function getSessionLocale(session: unknown, request?: Request): Locale {
  const sessionLocale = (session as { locale?: string | null } | null)?.locale;
  if (sessionLocale) {
    return resolveLocale(sessionLocale);
  }

  if (request) {
    return getLocaleFromRequest(request);
  }

  return "en";
}
