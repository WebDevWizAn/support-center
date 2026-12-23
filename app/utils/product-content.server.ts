import type { AdminApiContext } from "@shopify/shopify-app-react-router/server";
import type { Locale } from "../i18n/types";
import {
  DASHBOARD_CONTENT_TYPE_KEYS,
  getLocalizedContentType,
  type ContentTypeKey,
} from "../models/content-types";
import { listMetaobjects, type MetaobjectEntry } from "./metaobjects.server";
import {
  backfillStorefrontProductHandles,
  migrateLegacyProductAssociations,
} from "./product-association.server";
import { syncHelpCenterCatalog } from "./help-center-catalog.server";
import { listStoreProducts, type StoreProduct } from "./products.server";
import {
  entryIncludesProduct,
  productAssociationValue,
  type ProductCardData,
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
  const [products, groups] = await Promise.all([
    listStoreProducts(admin),
    Promise.all(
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
    ),
  ]);

  if (options?.mutate !== false) {
    const entries = groups.flatMap((group) => group.entries);
    await migrateLegacyProductAssociations(admin, products, entries);
    await backfillStorefrontProductHandles(admin, entries, products);
    try {
      await syncHelpCenterCatalog(admin, products, groups);
    } catch {
      // Storefront catalog sync should not block admin content management.
    }
  }

  return { products, groups };
}

export function toProductCards(
  products: StoreProduct[],
  groups: ContentGroup[],
): ProductCardData[] {
  return products
    .map((product) => ({
      id: product.id,
      title: product.title,
      handle: product.handle,
      imageUrl: product.imageUrl ?? "",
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
