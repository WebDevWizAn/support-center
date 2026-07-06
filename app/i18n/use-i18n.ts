import { useMemo, useState, useEffect } from "react";
import { useMatches } from "react-router";
import { createTranslator } from "./translator";
import type { Locale, Translator } from "./types";

export function useI18n(): { locale: Locale; t: Translator } {
  const matches = useMatches();
  
  // 1. 动态寻找所有匹配路由中含有 data.locale 的路由数据，解决 React Router v7 路由 ID 可能不一致的问题
  const appMatch = matches.find(
    (m) => m.data && typeof m.data === "object" && "locale" in m.data
  );
  const serverLocale = (appMatch?.data as { locale?: Locale })?.locale ?? "en";

  // 2. 状态保持
  const [locale, setLocale] = useState<Locale>(serverLocale);

  // 3. 在客户端加载后，检查本地 localStorage 缓存
  useEffect(() => {
    const localLocale = localStorage.getItem("hc_locale") as Locale | null;
    if (localLocale && (localLocale === "en" || localLocale === "zh-CN")) {
      setLocale(localLocale);
    } else {
      setLocale(serverLocale);
    }
  }, [serverLocale]);

  const t = useMemo(() => createTranslator(locale), [locale]);

  return { locale, t };
}
