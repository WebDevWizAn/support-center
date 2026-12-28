import type { AdminApiContext } from "@shopify/shopify-app-react-router/server";
import type { MetaobjectEntry } from "./metaobjects.server";
import { updateMetaobjectFields } from "./metaobjects.server";
import { listStoreProducts } from "./products.server";
import {
  formatProductHandles,
  LEGACY_PRODUCT_FIELD_KEY,
  parseProductTokens,
  PRODUCT_FIELD_KEY,
  productAssociationValue,
  resolveProductTokens,
  type StoreProduct,
} from "./products.shared";
import {
  listSupportProducts,
  migrateShopifyProductToSupportProduct,
} from "./support-products.server";

export const SUPPORT_PRODUCT_MIGRATE_LIMIT = 20;

function associatedTokens(entry: MetaobjectEntry): string[] {
  return [
    ...parseProductTokens(entry.fields[PRODUCT_FIELD_KEY] ?? ""),
    ...parseProductTokens(entry.fields[LEGACY_PRODUCT_FIELD_KEY] ?? ""),
    ...(entry.productIds ?? []),
  ];
}

export async function migrateLegacyAssociationsToSupportProducts(
  admin: AdminApiContext,
  supportProducts: StoreProduct[],
  entries: MetaobjectEntry[],
  limit = SUPPORT_PRODUCT_MIGRATE_LIMIT,
): Promise<StoreProduct[]> {
  const shopifyProducts = await listStoreProducts(admin);
  const nextProducts = [...supportProducts];
  let created = 0;

  for (const entry of entries) {
    if (created >= limit) break;

    const tokens = associatedTokens(entry);
    if (tokens.length === 0) continue;

    const resolvedSupport = resolveProductTokens(tokens.join(","), nextProducts);
    if (resolvedSupport.unmatched.length === 0) continue;

    const resolvedShopify = resolveProductTokens(
      resolvedSupport.unmatched.join(","),
      shopifyProducts,
    );

    for (const shopifyProduct of resolvedShopify.products) {
      if (created >= limit) break;
      const before = nextProducts.length;
      await migrateShopifyProductToSupportProduct(
        admin,
        shopifyProduct,
        nextProducts,
      );
      if (nextProducts.length > before) created += 1;
    }
  }

  return nextProducts;
}

export async function backfillSupportProductHandles(
  admin: AdminApiContext,
  entries: MetaobjectEntry[],
  products: StoreProduct[],
  limit = 25,
): Promise<number> {
  let updated = 0;

  for (const entry of entries) {
    if (updated >= limit) break;

    const tokens = associatedTokens(entry);
    if (tokens.length === 0) continue;

    const resolved = resolveProductTokens(tokens.join(","), products);
    if (resolved.products.length === 0) continue;

    const handles = formatProductHandles([
      ...resolved.products.map((product) => product.handle),
      ...resolved.unmatched.filter(
        (token) => !/^gid:\/\/shopify\/Product\/\d+$/i.test(token),
      ),
    ]);
    const storedProducts = (entry.fields[PRODUCT_FIELD_KEY] ?? "").trim();
    const storedLegacy = (entry.fields[LEGACY_PRODUCT_FIELD_KEY] ?? "").trim();
    const alreadyCleared = (entry.productIds?.length ?? 0) === 0;
    if (storedProducts === handles && storedLegacy === handles && alreadyCleared) {
      continue;
    }

    await updateMetaobjectFields(admin, entry.id, [
      { key: PRODUCT_FIELD_KEY, value: "[]" },
      { key: LEGACY_PRODUCT_FIELD_KEY, value: handles },
    ]);
    entry.productIds = [];
    entry.fields[PRODUCT_FIELD_KEY] = handles;
    entry.fields[LEGACY_PRODUCT_FIELD_KEY] = handles;
    updated += 1;
  }

  return updated;
}

export async function loadSupportProductsForContent(
  admin: AdminApiContext,
  entries: MetaobjectEntry[],
  options?: { mutate?: boolean },
): Promise<StoreProduct[]> {
  let products = await listSupportProducts(admin);
  if (options?.mutate === false) {
    return products;
  }

  const needsMigration = entries.some((entry) => {
    const tokens = associatedTokens(entry);
    if (tokens.length === 0) return false;
    const resolved = resolveProductTokens(
      productAssociationValue(entry.fields) || tokens.join(","),
      products,
    );
    return resolved.unmatched.length > 0 || (entry.productIds?.length ?? 0) > 0;
  });

  if (!needsMigration) {
    return products;
  }

  try {
    products = await migrateLegacyAssociationsToSupportProducts(
      admin,
      products,
      entries,
    );
    await backfillSupportProductHandles(admin, entries, products);
    return listSupportProducts(admin);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const body =
      error instanceof Error && "body" in error
        ? (error as Error & { body?: unknown }).body
        : undefined;
    console.error("Support product migration failed", message, body);
    return products;
  }
}
