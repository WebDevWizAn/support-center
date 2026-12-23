import type { AdminApiContext } from "@shopify/shopify-app-react-router/server";
import type { ContentTypeKey } from "../models/content-types";
import { TRANSLATABLE_FIELD_KEYS } from "../models/content-types";
import type { MetaobjectEntry } from "./metaobjects.server";
import type { ContentLanguageOption } from "./translations.shared";

export type { ContentLanguageOption };

export const CONTENT_LANGUAGE_BASES = ["en", "fr", "de"] as const;

export type ContentLanguageBase = (typeof CONTENT_LANGUAGE_BASES)[number];

export interface ShopLocale {
  locale: string;
  name: string;
  primary: boolean;
  published: boolean;
}

const LANGUAGE_LABELS: Record<ContentLanguageBase, string> = {
  en: "English",
  fr: "Français",
  de: "Deutsch",
};

export function languageBase(locale: string): string {
  return locale.toLowerCase().split("-")[0] ?? locale.toLowerCase();
}

function matchShopLocale(
  locales: ShopLocale[],
  base: string,
): ShopLocale | undefined {
  const normalized = base.toLowerCase();
  return (
    locales.find((item) => item.locale.toLowerCase() === normalized) ??
    locales.find((item) => languageBase(item.locale) === normalized)
  );
}

async function readGraphql(response: Response) {
  const json = await response.json();
  const errors = json.errors as Array<{ message?: string }> | undefined;
  if (errors?.length) {
    throw new Error(errors.map((error) => error.message).filter(Boolean).join(", "));
  }
  return json;
}

export async function loadShopLocales(
  admin: AdminApiContext,
): Promise<ShopLocale[]> {
  const response = await admin.graphql(
    `#graphql
      query SupportCenterShopLocales {
        shopLocales {
          locale
          name
          primary
          published
        }
      }`,
  );
  const json = await readGraphql(response);
  return (json.data?.shopLocales ?? []) as ShopLocale[];
}

export function buildContentLanguages(
  locales: ShopLocale[],
): ContentLanguageOption[] {
  const primary = locales.find((item) => item.primary);
  const options: ContentLanguageOption[] = [
    {
      code: "primary",
      label: primary ? `默认语言（${primary.name}）` : "默认语言",
      primary: true,
      published: true,
      available: true,
    },
  ];

  for (const base of CONTENT_LANGUAGE_BASES) {
    const match = matchShopLocale(locales, base);
    if (match && primary && match.locale === primary.locale) {
      continue;
    }

    options.push({
      code: match?.locale ?? base,
      label: LANGUAGE_LABELS[base],
      primary: false,
      published: match?.published ?? false,
      available: Boolean(match),
    });
  }

  return options;
}

export function resolveSelectedLanguage(
  requested: string | null,
  languages: ContentLanguageOption[],
): ContentLanguageOption {
  if (!requested || requested === "primary") {
    return languages[0];
  }

  return (
    languages.find(
      (item) =>
        item.code === requested ||
        languageBase(item.code) === languageBase(requested),
    ) ?? languages[0]
  );
}

const TRANSLATION_BATCH_SIZE = 50;

export interface ResourceTranslationRecord {
  fields: Record<string, string>;
  outdatedKeys: string[];
}

export async function loadTranslationRecords(
  admin: AdminApiContext,
  locale: string,
  resourceIds: Set<string>,
): Promise<Map<string, ResourceTranslationRecord>> {
  const translations = new Map<string, ResourceTranslationRecord>();
  const ids = [...resourceIds];

  for (const resourceId of ids) {
    translations.set(resourceId, { fields: {}, outdatedKeys: [] });
  }

  for (let index = 0; index < ids.length; index += TRANSLATION_BATCH_SIZE) {
    const chunk = ids.slice(index, index + TRANSLATION_BATCH_SIZE);
    const response = await admin.graphql(
      `#graphql
        query SupportCenterMetaobjectTranslations(
          $resourceIds: [ID!]!
          $locale: String!
          $first: Int!
        ) {
          translatableResourcesByIds(first: $first, resourceIds: $resourceIds) {
            nodes {
              resourceId
              translations(locale: $locale) {
                key
                value
                outdated
              }
            }
          }
        }`,
      {
        variables: {
          resourceIds: chunk,
          locale,
          first: chunk.length,
        },
      },
    );
    const json = await readGraphql(response);
    const nodes = (json.data?.translatableResourcesByIds?.nodes ?? []) as Array<{
      resourceId?: string;
      translations?: Array<{
        key?: string;
        value?: string | null;
        outdated?: boolean | null;
      }>;
    }>;

    for (const resource of nodes) {
      if (!resource.resourceId) continue;
      const fields: Record<string, string> = {};
      const outdatedKeys: string[] = [];
      for (const item of resource.translations ?? []) {
        if (item.key && item.value) {
          fields[item.key] = item.value;
        }
        if (item.key && item.outdated) {
          outdatedKeys.push(item.key);
        }
      }
      translations.set(resource.resourceId, { fields, outdatedKeys });
    }
  }

  return translations;
}

export async function loadTranslationsByResource(
  admin: AdminApiContext,
  locale: string,
  resourceIds: Set<string>,
): Promise<Map<string, Record<string, string>>> {
  const records = await loadTranslationRecords(admin, locale, resourceIds);
  const translations = new Map<string, Record<string, string>>();

  for (const [resourceId, record] of records) {
    translations.set(resourceId, record.fields);
  }

  return translations;
}

export function applyFieldTranslations(
  entries: MetaobjectEntry[],
  translations: Map<string, Record<string, string>>,
  keys: readonly string[],
  listField: string,
): MetaobjectEntry[] {
  return entries.map((entry) => {
    const translated = translations.get(entry.id) ?? {};
    const fields = { ...entry.fields };

    for (const key of keys) {
      if (translated[key]) {
        fields[key] = translated[key];
      }
    }

    return {
      ...entry,
      fields,
      translationStatus: translated[listField]?.trim()
        ? "translated"
        : "missing",
    };
  });
}

export async function saveContentTranslation(
  admin: AdminApiContext,
  resourceId: string,
  locale: string,
  contentKey: ContentTypeKey,
  values: Record<string, string>,
): Promise<void> {
  const response = await admin.graphql(
    `#graphql
      query SupportCenterTranslatableContent($id: ID!) {
        translatableResource(resourceId: $id) {
          translatableContent {
            key
            digest
          }
        }
      }`,
    { variables: { id: resourceId } },
  );
  const json = await readGraphql(response);
  const content = (json.data?.translatableResource?.translatableContent ??
    []) as Array<{ key?: string; digest?: string }>;
  const digestByKey = new Map<string, string>();

  for (const item of content) {
    if (item.key && item.digest) {
      digestByKey.set(item.key, item.digest);
    }
  }

  const keys = TRANSLATABLE_FIELD_KEYS[contentKey];
  const translations: Array<{
    key: string;
    value: string;
    locale: string;
    translatableContentDigest: string;
  }> = [];
  const removeKeys: string[] = [];

  for (const key of keys) {
    const digest = digestByKey.get(key);
    if (!digest) {
      continue;
    }

    const value = values[key]?.trim() ?? "";
    if (value) {
      translations.push({
        key,
        value,
        locale,
        translatableContentDigest: digest,
      });
    } else {
      removeKeys.push(key);
    }
  }

  if (translations.length > 0) {
    const registerResponse = await admin.graphql(
      `#graphql
        mutation SupportCenterRegisterTranslations(
          $resourceId: ID!
          $translations: [TranslationInput!]!
        ) {
          translationsRegister(resourceId: $resourceId, translations: $translations) {
            userErrors {
              field
              message
            }
          }
        }`,
      { variables: { resourceId, translations } },
    );
    const registerJson = await readGraphql(registerResponse);
    const userErrors =
      registerJson.data?.translationsRegister?.userErrors ?? [];
    if (userErrors.length > 0) {
      throw new Error(
        userErrors
          .map((error: { message: string }) => error.message)
          .join(", "),
      );
    }
  }

  if (removeKeys.length > 0) {
    const removeResponse = await admin.graphql(
      `#graphql
        mutation SupportCenterRemoveTranslations(
          $resourceId: ID!
          $translationKeys: [String!]!
          $locales: [String!]!
        ) {
          translationsRemove(
            resourceId: $resourceId
            translationKeys: $translationKeys
            locales: $locales
          ) {
            userErrors {
              field
              message
            }
          }
        }`,
      {
        variables: {
          resourceId,
          translationKeys: removeKeys,
          locales: [locale],
        },
      },
    );
    const removeJson = await readGraphql(removeResponse);
    const userErrors = removeJson.data?.translationsRemove?.userErrors ?? [];
    if (userErrors.length > 0) {
      throw new Error(
        userErrors
          .map((error: { message: string }) => error.message)
          .join(", "),
      );
    }
  }
}
