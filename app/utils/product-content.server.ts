import type { AdminApiContext } from "@shopify/shopify-app-react-router/server";
import type { Locale } from "../i18n/types";
import {
  DASHBOARD_CONTENT_TYPE_KEYS,
  getLocalizedContentType,
  type ContentTypeKey,
} from "../models/content-types";
import { listMetaobjects, type MetaobjectEntry } from "./metaobjects.server";
import { syncHelpCenterCatalog } from "./help-center-catalog.server";
import { loadSupportProductsForContent } from "./support-product-migration.server";
import {
  entryIncludesProduct,
  productAssociationValue,
  type ManagedProduct,
  type StoreProduct,
} from "./products.shared";

export interface ContentGroup {
  key: ContentTypeKey;
  heading: string;
  description: string;
  singularName: string;
  routePath: string;
  listField: string;
  entries: MetaobjectEntry[];
}

export async function loadProductContent(
  admin: AdminApiContext,
  locale: Locale,
  options?: { mutate?: boolean },
): Promise<{ products: StoreProduct[]; groups: ContentGroup[] }> {
  const groups = await Promise.all(
    DASHBOARD_CONTENT_TYPE_KEYS.map(async (key) => {
      const config = getLocalizedContentType(key, locale);
      const entries = await listMetaobjects(admin, config);

      return {
        key,
        heading: config.heading,
        description: config.description,
        singularName: config.singularName,
        routePath: config.routePath,
        listField: config.listField,
        entries,
      };
    }),
  );

  const entries = groups.flatMap((group) => group.entries);
  const products = await loadSupportProductsForContent(admin, entries, options);

  if (options?.mutate !== false) {
    try {
      await syncHelpCenterCatalog(admin, products, groups);
    } catch {
      // Storefront catalog sync should not block admin content management.
    }
  }

  return { products, groups };
}

export function toManagedProducts(
  products: StoreProduct[],
  groups: ContentGroup[],
): ManagedProduct[] {
  return products
    .map((product) => ({
      ...product,
      contentCount: groups.reduce(
        (sum, group) =>
          sum +
          group.entries.filter((entry) =>
            entryIncludesProduct(productAssociationValue(entry.fields), product),
          ).length,
        0,
      ),
    }))
    .sort(
      (left, right) =>
        right.contentCount - left.contentCount ||
        left.title.localeCompare(right.title),
    );
}
