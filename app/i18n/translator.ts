import { en } from "./locales/en";
import { zhCN } from "./locales/zh-CN";
import type { Locale, MessageTree, Translator } from "./types";

const catalogs: Record<Locale, MessageTree> = {
  en,
  "zh-CN": zhCN,
};

function getMessageValue(tree: MessageTree, key: string): string | undefined {
  const parts = key.split(".");
  let current: MessageTree | string | undefined = tree;

  for (const part of parts) {
    if (typeof current !== "object" || current == null) {
      return undefined;
    }

    current = current[part];
  }

  return typeof current === "string" ? current : undefined;
}

export function getMessages(locale: Locale): MessageTree {
  return catalogs[locale] ?? catalogs.en;
}

export function createTranslator(locale: Locale): Translator {
  const messages = getMessages(locale);

  return (key, vars) => {
    let value = getMessageValue(messages, key) ?? key;

    if (vars) {
      for (const [name, replacement] of Object.entries(vars)) {
        value = value.replaceAll(`{{${name}}}`, String(replacement));
      }
    }

    return value;
  };
}
