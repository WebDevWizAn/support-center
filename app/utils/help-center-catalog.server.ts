import type { AdminApiContext } from "@shopify/shopify-app-react-router/server";
import type { ContentGroup } from "./product-content.server";
import {
  entryIncludesProduct,
  parseProductHandles,
  productAssociationValue,
  resolveStorefrontProductHandles,
  type StoreProduct,
} from "./products.shared";
import type { MetaobjectEntry } from "./metaobjects.server";

export const HELP_CENTER_PRODUCTS_METAFIELD_KEY = "help_center_products";
export const HELP_CENTER_CATALOG_METAOBJECT_TYPE = "$app:help_center_catalog";
export const HELP_CENTER_CATALOG_METAOBJECT_HANDLE = "storefront";
export const HELP_CENTER_CATALOG_PAYLOAD_FIELD = "payload";

export interface HelpCenterCatalogProduct {
  handle: string;
  title: string;
  description: string;
  imageUrl: string;
  url: string;
  storefrontVisible: boolean;
  shopifyHandle?: string;
}

export interface HelpCenterCatalogPayload {
  products: HelpCenterCatalogProduct[];
  entries: Record<string, string>;
}

function truncateDescription(value: string): string {
  const text = value.replace(/\s+/g, " ").trim();
  if (text.length <= 220) return text;
  return `${text.slice(0, 217)}...`;
}

function isStorefrontVisible(product: StoreProduct): boolean {
  if (product.published === false) return false;
  if (product.status && product.status !== "ACTIVE") return false;
  return true;
}

function catalogEntryKey(id: string): string {
  const match = String(id).match(/(\d+)(?:\?.*)?$/);
  return match?.[1] ?? id;
}

function entryHasProduct(
  entry: MetaobjectEntry,
  product: StoreProduct,
  products: StoreProduct[],
): boolean {
  if (entryIncludesProduct(productAssociationValue(entry.fields), product)) {
    return true;
  }

  return parseProductHandles(
    resolveStorefrontProductHandles(entry.fields, products, entry.productIds),
  ).includes(product.handle);
}

export function buildHelpCenterCatalog(
  products: StoreProduct[],
  groups: ContentGroup[],
): HelpCenterCatalogProduct[] {
  return products
    .filter((product) =>
      groups.some((group) =>
        group.entries.some((entry) => entryHasProduct(entry, product, products)),
      ),
    )
    .map((product) => ({
      handle: product.handle,
      title: product.title,
      description: truncateDescription(product.description ?? ""),
      imageUrl: product.imageUrl ?? "",
      url:
        product.onlineStoreUrl ||
        (product.shopifyHandle
          ? `/products/${product.shopifyHandle}`
          : `/products/${product.handle}`),
      storefrontVisible: isStorefrontVisible(product),
      shopifyHandle: product.shopifyHandle || product.handle,
    }))
    .sort((left, right) => left.title.localeCompare(right.title));
}

export function buildHelpCenterCatalogPayload(
  products: StoreProduct[],
  groups: ContentGroup[],
): HelpCenterCatalogPayload {
  const entries: Record<string, string> = {};

  for (const group of groups) {
    for (const entry of group.entries) {
      const handles = resolveStorefrontProductHandles(
        entry.fields,
        products,
        entry.productIds,
      );
      if (!handles) continue;
      entries[catalogEntryKey(entry.id)] = handles;
    }
  }

  return {
    products: buildHelpCenterCatalog(products, groups),
    entries,
  };
}

async function readAdminJson(response: Response): Promise<{
  data?: Record<string, unknown>;
  errors?: Array<{ message?: string }>;
}> {
  return (await response.json()) as {
    data?: Record<string, unknown>;
    errors?: Array<{ message?: string }>;
  };
}

async function syncHelpCenterCatalogMetaobject(
  admin: AdminApiContext,
  payload: HelpCenterCatalogPayload,
): Promise<void> {
  const nextValue = JSON.stringify(payload);
  const currentResponse = await admin.graphql(
    `#graphql
      query SupportCenterHelpCenterCatalogMetaobject($handle: MetaobjectHandleInput!) {
        metaobjectByHandle(handle: $handle) {
          payload: field(key: "payload") {
            jsonValue
          }
        }
      }`,
    {
      variables: {
        handle: {
          type: HELP_CENTER_CATALOG_METAOBJECT_TYPE,
          handle: HELP_CENTER_CATALOG_METAOBJECT_HANDLE,
        },
      },
    },
  );
  const currentJson = await readAdminJson(currentResponse);
  if (currentJson.errors?.length) {
    throw new Error(
      currentJson.errors.map((error) => error.message ?? "catalog query failed").join(", "),
    );
  }

  const currentPayload = (
    currentJson.data?.metaobjectByHandle as
      | { payload?: { jsonValue?: unknown } | null }
      | null
      | undefined
  )?.payload?.jsonValue;
  if (JSON.stringify(currentPayload ?? null) === nextValue) return;

  const response = await admin.graphql(
    `#graphql
      mutation SupportCenterUpsertHelpCenterCatalog(
        $handle: MetaobjectHandleInput!
        $metaobject: MetaobjectUpsertInput!
      ) {
        metaobjectUpsert(handle: $handle, metaobject: $metaobject) {
          metaobject {
            handle
          }
          userErrors {
            field
            message
          }
        }
      }`,
    {
      variables: {
        handle: {
          type: HELP_CENTER_CATALOG_METAOBJECT_TYPE,
          handle: HELP_CENTER_CATALOG_METAOBJECT_HANDLE,
        },
        metaobject: {
          fields: [{ key: HELP_CENTER_CATALOG_PAYLOAD_FIELD, value: nextValue }],
        },
      },
    },
  );
  const json = await readAdminJson(response);
  if (json.errors?.length) {
    throw new Error(
      json.errors.map((error) => error.message ?? "catalog upsert failed").join(", "),
    );
  }
  const userErrors =
    (
      json.data?.metaobjectUpsert as
        | { userErrors?: Array<{ message: string }> }
        | undefined
    )?.userErrors ?? [];
  if (userErrors.length > 0) {
    throw new Error(userErrors.map((error) => error.message).join(", "));
  }
}

async function syncHelpCenterCatalogMetafield(
  admin: AdminApiContext,
  products: HelpCenterCatalogProduct[],
): Promise<void> {
  const nextValue = JSON.stringify(products);

  const shopResponse = await admin.graphql(
    `#graphql
      query SupportCenterHelpCenterCatalogShop {
        shop {
          id
          catalog: metafield(key: "help_center_products") {
            jsonValue
          }
        }
      }`,
  );
  const shopJson = (await shopResponse.json()) as {
    data?: {
      shop?: {
        id?: string;
        catalog?: { jsonValue?: unknown } | null;
      };
    };
  };
  const shopId = shopJson.data?.shop?.id;
  if (!shopId) return;

  const currentValue = JSON.stringify(shopJson.data?.shop?.catalog?.jsonValue ?? null);
  if (currentValue === nextValue) return;

  const response = await admin.graphql(
    `#graphql
      mutation SupportCenterSetHelpCenterCatalog($metafields: [MetafieldsSetInput!]!) {
        metafieldsSet(metafields: $metafields) {
          userErrors {
            field
            message
          }
        }
      }`,
    {
      variables: {
        metafields: [
          {
            ownerId: shopId,
            key: HELP_CENTER_PRODUCTS_METAFIELD_KEY,
            type: "json",
            value: nextValue,
          },
        ],
      },
    },
  );
  const json = (await response.json()) as {
    data?: {
      metafieldsSet?: {
        userErrors?: Array<{ message: string }>;
      };
    };
  };
  const userErrors = json.data?.metafieldsSet?.userErrors ?? [];
  if (userErrors.length > 0) {
    throw new Error(userErrors.map((error) => error.message).join(", "));
  }
}

export async function syncHelpCenterCatalog(
  admin: AdminApiContext,
  products: StoreProduct[],
  groups: ContentGroup[],
): Promise<void> {
  const payload = buildHelpCenterCatalogPayload(products, groups);
  const errors: string[] = [];

  try {
    await syncHelpCenterCatalogMetaobject(admin, payload);
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error));
  }

  try {
    await syncHelpCenterCatalogMetafield(admin, payload.products);
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error));
  }

  if (errors.length === 2) {
    throw new Error(errors.join("; "));
  }
}
