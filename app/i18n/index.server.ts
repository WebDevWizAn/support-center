import { createTranslator, getMessages } from "./translator";
import type { Locale } from "./types";

export type { Locale, MessageTree, Translator } from "./types";
export { createTranslator, getMessages } from "./translator";

/** 语言 Cookie 名称，与 app.settings.tsx 保持一致 */
const LOCALE_COOKIE = "hc_locale";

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

/** 从请求 Cookie 中读取用户手动设置的语言偏好 */
export function getLocaleFromCookie(request: Request): Locale | null {
  const cookieHeader = request.headers.get("Cookie") ?? "";
  const match = cookieHeader
    .split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${LOCALE_COOKIE}=`));

  if (!match) return null;
  const value = match.slice(LOCALE_COOKIE.length + 1).trim();
  return resolveLocale(value);
}

export function getTranslatorForLocale(locale: Locale) {
  return createTranslator(locale);
}

/**
 * 语言解析优先级：
 * 1. Cookie hc_locale（用户在设置页手动选择）
 * 2. Session locale（Shopify 会话语言）
 * 3. Accept-Language 请求头
 * 4. 默认 "en"
 */
export function getSessionLocale(session: unknown, request?: Request): Locale {
  /* 优先读取 Cookie */
  if (request) {
    const cookieLocale = getLocaleFromCookie(request);
    if (cookieLocale) return cookieLocale;
  }

  /* 其次读取 Shopify Session locale */
  const sessionLocale = (session as { locale?: string | null } | null)?.locale;
  if (sessionLocale) {
    return resolveLocale(sessionLocale);
  }

  /* 最后读取浏览器语言 */
  if (request) {
    return getLocaleFromRequest(request);
  }

  return "en";
}
