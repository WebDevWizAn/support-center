import type { AdminApiContext } from "@shopify/shopify-app-react-router/server";
import type { MetaobjectEntry } from "./metaobjects.server";
import { updateMetaobjectFields } from "./metaobjects.server";
import {
  formatProductHandles,
  formatProductReferenceValue,
  LEGACY_PRODUCT_FIELD_KEY,
  PRODUCT_FIELD_KEY,
  resolveProductTokens,
  resolveStorefrontProductHandles,
  type StoreProduct,
} from "./products.shared";

export const PRODUCT_ASSOCIATION_MIGRATE_LIMIT = 4;

const CONTENT_METAOBJECT_TYPES = [
  "$app:faq",
  "$app:video_tutorial",
  "$app:tutorial",
  "$app:manual",
  "$app:firmware",
  "$app:troubleshooting",
] as const;

async function productsFieldReady(admin: AdminApiContext): Promise<boolean> {
  const response = await admin.graphql(
    `#graphql
      query SupportCenterProductFieldReady($type: String!) {
        metaobjectDefinitionByType(type: $type) {
          fieldDefinitions {
            key
            type {
              name
            }
          }
        }
      }`,
    { variables: { type: CONTENT_METAOBJECT_TYPES[0] } },
  );

  const json = (await response.json()) as {
    data?: {
      metaobjectDefinitionByType?: {
        fieldDefinitions?: Array<{ key: string; type?: { name?: string } }>;
      } | null;
    };
  };

  return Boolean(
    json.data?.metaobjectDefinitionByType?.fieldDefinitions?.some(
      (field) =>
        field.key === PRODUCT_FIELD_KEY &&
        field.type?.name === "list.product_reference",
    ),
  );
}

function needsMigration(entry: MetaobjectEntry): boolean {
  const legacy = (entry.fields[LEGACY_PRODUCT_FIELD_KEY] ?? "").trim();
  if (!legacy) return false;
  return (entry.productIds?.length ?? 0) === 0;
}

export async function migrateLegacyProductAssociations(
  admin: AdminApiContext,
  products: StoreProduct[],
  entries: MetaobjectEntry[],
  limit = PRODUCT_ASSOCIATION_MIGRATE_LIMIT,
): Promise<number> {
  const pending = entries.filter(needsMigration);
  if (pending.length === 0) return 0;
  if (!(await productsFieldReady(admin))) return 0;

  let migrated = 0;

  for (const entry of pending) {
    if (migrated >= limit) break;

    const legacy = entry.fields[LEGACY_PRODUCT_FIELD_KEY] ?? "";
    const resolved = resolveProductTokens(legacy, products);
    if (resolved.products.length === 0) {
      continue;
    }

    const fields = [
      {
        key: PRODUCT_FIELD_KEY,
        value: formatProductReferenceValue(
          resolved.products.map((product) => product.id),
        ),
      },
    ];

    const handles = formatProductHandles([
      ...resolved.products.map((product) => product.handle),
      ...resolved.unmatched,
    ]);
    fields.push({ key: LEGACY_PRODUCT_FIELD_KEY, value: handles });

    await updateMetaobjectFields(admin, entry.id, fields);

    entry.productIds = resolved.products.map((product) => product.id);
    entry.fields[PRODUCT_FIELD_KEY] = formatProductHandles(
      resolved.products.map((product) => product.handle),
    );
    entry.fields[LEGACY_PRODUCT_FIELD_KEY] = handles;

    migrated += 1;
  }

  return migrated;
}

export async function backfillStorefrontProductHandles(
  admin: AdminApiContext,
  entries: MetaobjectEntry[],
  products: StoreProduct[],
  limit = 250,
): Promise<number> {
  let updated = 0;

  for (const entry of entries) {
    if (updated >= limit) break;

    const handles = resolveStorefrontProductHandles(
      entry.fields,
      products,
      entry.productIds,
    );
    const stored = (entry.fields[LEGACY_PRODUCT_FIELD_KEY] ?? "").trim();
    if (!handles || stored === handles) continue;

    await updateMetaobjectFields(admin, entry.id, [
      { key: LEGACY_PRODUCT_FIELD_KEY, value: handles },
    ]);
    entry.fields[LEGACY_PRODUCT_FIELD_KEY] = handles;
    updated += 1;
  }

  return updated;
}
