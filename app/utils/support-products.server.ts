import type { AdminApiContext } from "@shopify/shopify-app-react-router/server";
import { slugifyHandle } from "../models/content-types";
import type { Translator } from "../i18n/types";
import {
  getProductNumericId,
  type ShopifyCatalogProduct,
  type ShopifyCatalogVariant,
  type StoreProduct,
} from "./products.shared";

export const SUPPORT_PRODUCT_TYPE = "$app:support_product";

export interface SupportProductInput {
  title: string;
  handle?: string;
  sku?: string;
  description?: string;
  imageUrl?: string;
  productUrl?: string;
  shopifyProductId?: string;
  shopifyVariantId?: string;
  shopifyHandle?: string;
  source?: string;
  published?: boolean;
  sortOrder?: number;
}

interface GraphqlField {
  key: string;
  value: string | null;
}

interface GraphqlMetaobjectNode {
  id: string;
  handle: string;
  fields: GraphqlField[];
}

function fieldMap(node: GraphqlMetaobjectNode): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const field of node.fields) {
    fields[field.key] = field.value ?? "";
  }
  return fields;
}

function isPublishedValue(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  return normalized === "" || normalized === "true" || normalized === "1";
}

export function toStoreProduct(node: GraphqlMetaobjectNode): StoreProduct {
  const fields = fieldMap(node);
  const published = isPublishedValue(fields.published ?? "");
  return {
    id: node.id,
    title: fields.title || node.handle,
    handle: node.handle,
    imageUrl: fields.image_url ?? "",
    description: fields.description ?? "",
    status: published ? "ACTIVE" : "DRAFT",
    onlineStoreUrl: fields.product_url ?? "",
    sku: fields.sku ?? "",
    shopifyProductId: fields.shopify_product_id ?? "",
    shopifyVariantId: fields.shopify_variant_id ?? "",
    shopifyHandle: fields.shopify_handle ?? "",
    source: fields.source || "manual",
    published,
  };
}

const SINGLE_LINE_LIMIT = 255;
const MULTI_LINE_LIMIT = 50000;

function clip(value: string, limit: number): string {
  return value.length <= limit ? value : value.slice(0, limit);
}

function valuesFromInput(input: SupportProductInput): Record<string, string> {
  const title = clip(input.title.trim(), SINGLE_LINE_LIMIT) || "Product";
  return {
    title,
    sku: clip((input.sku ?? "").trim(), SINGLE_LINE_LIMIT),
    description: clip((input.description ?? "").trim(), MULTI_LINE_LIMIT),
    image_url: clip((input.imageUrl ?? "").trim(), SINGLE_LINE_LIMIT),
    product_url: clip((input.productUrl ?? "").trim(), SINGLE_LINE_LIMIT),
    shopify_product_id: clip((input.shopifyProductId ?? "").trim(), SINGLE_LINE_LIMIT),
    shopify_variant_id: clip((input.shopifyVariantId ?? "").trim(), SINGLE_LINE_LIMIT),
    shopify_handle: clip((input.shopifyHandle ?? "").trim(), SINGLE_LINE_LIMIT),
    source: clip((input.source ?? "manual").trim() || "manual", SINGLE_LINE_LIMIT),
    sort_order: String(input.sortOrder ?? 0),
    published: input.published === false ? "false" : "true",
  };
}

function fieldsFromInput(
  input: SupportProductInput,
): Array<{ key: string; value: string }> {
  return Object.entries(valuesFromInput(input)).map(([key, value]) => ({
    key,
    value,
  }));
}

function graphqlErrorDetails(error: unknown): {
  message: string;
  body?: unknown;
} {
  if (error instanceof Error) {
    const body =
      "body" in error ? (error as Error & { body?: unknown }).body : undefined;
    return { message: error.message, body };
  }
  return { message: String(error) };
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

function throwGraphqlErrors(
  json: { errors?: Array<{ message?: string }> },
  fallback: string,
): void {
  if (json.errors?.length) {
    throw new Error(
      json.errors.map((error) => error.message ?? fallback).join(", "),
    );
  }
}

export async function listSupportProducts(
  admin: AdminApiContext,
): Promise<StoreProduct[]> {
  const products: StoreProduct[] = [];
  let cursor: string | null = null;

  try {
    for (let page = 0; page < 20; page += 1) {
      const response = await admin.graphql(
        `#graphql
          query SupportCenterListSupportProducts($type: String!, $cursor: String) {
            metaobjects(type: $type, first: 100, after: $cursor) {
              pageInfo {
                hasNextPage
                endCursor
              }
              nodes {
                id
                handle
                fields {
                  key
                  value
                }
              }
            }
          }`,
        { variables: { type: SUPPORT_PRODUCT_TYPE, cursor } },
      );
      const json = await readAdminJson(response);
      if (json.errors?.length) {
        return [];
      }

      const connection = json.data?.metaobjects as
        | {
            pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
            nodes?: GraphqlMetaobjectNode[];
          }
        | undefined;
      for (const node of connection?.nodes ?? []) {
        products.push(toStoreProduct(node));
      }

      if (!connection?.pageInfo?.hasNextPage || !connection.pageInfo.endCursor) {
        break;
      }
      cursor = connection.pageInfo.endCursor;
    }
  } catch {
    return [];
  }

  return products.sort((left, right) => left.title.localeCompare(right.title));
}

export async function findSupportProductById(
  admin: AdminApiContext,
  id: string,
): Promise<StoreProduct | null> {
  const response = await admin.graphql(
    `#graphql
      query SupportCenterSupportProductById($id: ID!) {
        metaobject(id: $id) {
          id
          handle
          type
          fields {
            key
            value
          }
        }
      }`,
    { variables: { id } },
  );
  const json = await readAdminJson(response);
  throwGraphqlErrors(json, "support product query failed");
  const node = json.data?.metaobject as
    | (GraphqlMetaobjectNode & { type?: string | null })
    | null
    | undefined;
  if (
    !node ||
    (node.type &&
      node.type !== SUPPORT_PRODUCT_TYPE &&
      !node.type.endsWith("support_product"))
  ) {
    return null;
  }
  return toStoreProduct(node);
}

export async function findSupportProductByHandle(
  admin: AdminApiContext,
  handle: string,
): Promise<StoreProduct | null> {
  const response = await admin.graphql(
    `#graphql
      query SupportCenterSupportProductByHandle($handle: MetaobjectHandleInput!) {
        metaobjectByHandle(handle: $handle) {
          id
          handle
          fields {
            key
            value
          }
        }
      }`,
    {
      variables: {
        handle: { type: SUPPORT_PRODUCT_TYPE, handle },
      },
    },
  );
  const json = await readAdminJson(response);
  throwGraphqlErrors(json, "support product query failed");
  const node = json.data?.metaobjectByHandle as GraphqlMetaobjectNode | null;
  return node ? toStoreProduct(node) : null;
}

function uniqueHandle(
  preferred: string,
  existing: StoreProduct[],
  currentId?: string,
): string {
  const taken = new Set(
    existing
      .filter((product) => product.id !== currentId)
      .map((product) => product.handle.toLowerCase()),
  );
  const base = slugifyHandle(preferred);
  if (!taken.has(base)) return base;

  for (let index = 2; index < 1000; index += 1) {
    const candidate = slugifyHandle(`${base}-${index}`);
    if (!taken.has(candidate)) return candidate;
  }

  return slugifyHandle(`${base}-${Date.now().toString(36)}`);
}

export function supportProductHandleForVariant(
  product: ShopifyCatalogProduct,
  variant: ShopifyCatalogVariant,
): string {
  const variantCount = product.variants.length;
  const isDefault =
    variantCount <= 1 ||
    variant.title.trim().toLowerCase() === "default title";
  if (isDefault) return slugifyHandle(product.handle);

  const suffix = slugifyHandle(
    variant.sku || variant.title || getProductNumericId(variant.id),
  );
  return slugifyHandle(`${product.handle}-${suffix}`);
}

export function supportProductTitleForVariant(
  product: ShopifyCatalogProduct,
  variant: ShopifyCatalogVariant,
): string {
  const variantCount = product.variants.length;
  const isDefault =
    variantCount <= 1 ||
    variant.title.trim().toLowerCase() === "default title";
  if (isDefault) return product.title;
  return `${product.title} - ${variant.title}`;
}

function variantProductUrl(
  product: ShopifyCatalogProduct,
  variant: ShopifyCatalogVariant,
): string {
  const base = product.onlineStoreUrl || `/products/${product.handle}`;
  if (!variant.id) return base;
  const variantId = getProductNumericId(variant.id);
  const joiner = base.includes("?") ? "&" : "?";
  return `${base}${joiner}variant=${variantId}`;
}

export async function upsertSupportProduct(
  admin: AdminApiContext,
  handle: string,
  input: SupportProductInput,
): Promise<StoreProduct> {
  let response: Response;
  try {
    response = await admin.graphql(
      `#graphql
        mutation SupportCenterUpsertSupportProduct(
          $handle: MetaobjectHandleInput!
          $metaobject: MetaobjectUpsertInput!
        ) {
          metaobjectUpsert(handle: $handle, metaobject: $metaobject) {
            metaobject {
              id
              handle
              fields {
                key
                value
              }
            }
            userErrors {
              field
              message
            }
          }
        }`,
      {
        variables: {
          handle: { type: SUPPORT_PRODUCT_TYPE, handle },
          metaobject: { fields: fieldsFromInput({ ...input, handle }) },
        },
      },
    );
  } catch (error) {
    const details = graphqlErrorDetails(error);
    console.error(
      "Support product upsert GraphQL failed",
      details.message,
      details.body,
    );
    throw error instanceof Error ? error : new Error(details.message);
  }
  const json = await readAdminJson(response);
  throwGraphqlErrors(json, "support product upsert failed");
  const userErrors =
    (
      json.data?.metaobjectUpsert as
        | { userErrors?: Array<{ message: string }> }
        | undefined
    )?.userErrors ?? [];
  if (userErrors.length > 0) {
    throw new Error(userErrors.map((error) => error.message).join(", "));
  }
  const node = (
    json.data?.metaobjectUpsert as { metaobject?: GraphqlMetaobjectNode } | undefined
  )?.metaobject;
  if (!node) {
    throw new Error("support_product_upsert_failed");
  }
  return toStoreProduct(node);
}

function shopifyFieldsFromForm(formData: FormData) {
  return {
    sku: String(formData.get("sku") ?? ""),
    description: String(formData.get("description") ?? ""),
    productUrl: String(formData.get("productUrl") ?? ""),
    shopifyProductId: String(formData.get("shopifyProductId") ?? ""),
    shopifyVariantId: String(formData.get("shopifyVariantId") ?? ""),
    shopifyHandle: String(formData.get("shopifyHandle") ?? ""),
    source: String(formData.get("source") ?? ""),
  };
}

export async function createSupportProduct(
  admin: AdminApiContext,
  formData: FormData,
  t: Translator,
): Promise<StoreProduct> {
  const title = String(formData.get("title") ?? "").trim();
  if (!title) {
    throw new Error(t("messages.fieldRequired", { label: t("productAdmin.fields.title") }));
  }

  const existing = await listSupportProducts(admin);
  const handle = uniqueHandle(title, existing);
  const shopifyFields = shopifyFieldsFromForm(formData);
  const imported = Boolean(shopifyFields.shopifyVariantId.trim());

  return upsertSupportProduct(admin, handle, {
    title,
    handle,
    imageUrl: String(formData.get("imageUrl") ?? ""),
    sku: imported ? shopifyFields.sku : "",
    description: imported ? shopifyFields.description : "",
    productUrl: imported ? shopifyFields.productUrl : "",
    shopifyProductId: imported ? shopifyFields.shopifyProductId : "",
    shopifyVariantId: imported ? shopifyFields.shopifyVariantId : "",
    shopifyHandle: imported ? shopifyFields.shopifyHandle : "",
    source: imported ? "shopify" : "manual",
    published: true,
    sortOrder: existing.length,
  });
}

export async function updateSupportProduct(
  admin: AdminApiContext,
  formData: FormData,
  t: Translator,
): Promise<StoreProduct> {
  const id = String(formData.get("id") ?? "");
  const title = String(formData.get("title") ?? "").trim();
  if (!id) {
    throw new Error(t("messages.missingEntryId"));
  }
  if (!title) {
    throw new Error(t("messages.fieldRequired", { label: t("productAdmin.fields.title") }));
  }

  const existing = await findSupportProductById(admin, id);
  if (!existing) {
    throw new Error(t("messages.missingEntryId"));
  }

  const shopifyFields = shopifyFieldsFromForm(formData);
  const imported = Boolean(shopifyFields.shopifyVariantId.trim());

  return upsertSupportProduct(admin, existing.handle, {
    title,
    handle: existing.handle,
    sku: imported ? shopifyFields.sku : existing.sku,
    description: imported ? shopifyFields.description : existing.description,
    imageUrl: String(formData.get("imageUrl") ?? ""),
    productUrl: imported ? shopifyFields.productUrl : existing.onlineStoreUrl,
    shopifyProductId: imported
      ? shopifyFields.shopifyProductId
      : existing.shopifyProductId,
    shopifyVariantId: imported
      ? shopifyFields.shopifyVariantId
      : existing.shopifyVariantId,
    shopifyHandle: imported
      ? shopifyFields.shopifyHandle
      : existing.shopifyHandle,
    source: imported ? "shopify" : existing.source,
    published: existing.published !== false,
  });
}

export async function deleteSupportProduct(
  admin: AdminApiContext,
  formData: FormData,
  t: Translator,
): Promise<void> {
  const id = String(formData.get("id") ?? "");
  if (!id) {
    throw new Error(t("messages.missingEntryId"));
  }

  const response = await admin.graphql(
    `#graphql
      mutation SupportCenterDeleteSupportProduct($id: ID!) {
        metaobjectDelete(id: $id) {
          deletedId
          userErrors {
            field
            message
          }
        }
      }`,
    { variables: { id } },
  );
  const json = await readAdminJson(response);
  throwGraphqlErrors(json, "support product delete failed");
  const userErrors =
    (
      json.data?.metaobjectDelete as
        | { userErrors?: Array<{ message: string }> }
        | undefined
    )?.userErrors ?? [];
  if (userErrors.length > 0) {
    throw new Error(userErrors.map((error) => error.message).join(", "));
  }
}

export async function importShopifyVariants(
  admin: AdminApiContext,
  catalog: ShopifyCatalogProduct[],
  variantIds: string[],
): Promise<{ imported: number; skipped: number }> {
  const selected = new Set(variantIds.filter(Boolean));
  if (selected.size === 0) {
    return { imported: 0, skipped: 0 };
  }

  const existing = await listSupportProducts(admin);
  const importedVariantIds = new Set(
    existing
      .map((product) => product.shopifyVariantId ?? "")
      .filter(Boolean),
  );
  let imported = 0;
  let skipped = 0;
  let sortOrder = existing.length;

  for (const product of catalog) {
    for (const variant of product.variants) {
      if (!selected.has(variant.id)) continue;
      if (importedVariantIds.has(variant.id)) {
        skipped += 1;
        continue;
      }

      const preferredHandle = supportProductHandleForVariant(product, variant);
      const handle = uniqueHandle(preferredHandle, existing);
      const created = await upsertSupportProduct(admin, handle, {
        title: supportProductTitleForVariant(product, variant),
        handle,
        sku: variant.sku,
        description: product.description,
        imageUrl: variant.imageUrl || product.imageUrl,
        productUrl: variantProductUrl(product, variant),
        shopifyProductId: product.id,
        shopifyVariantId: variant.id,
        shopifyHandle: product.handle,
        source: "shopify",
        published: product.status === "ACTIVE",
        sortOrder,
      });
      existing.push(created);
      importedVariantIds.add(variant.id);
      imported += 1;
      sortOrder += 1;
    }
  }

  return { imported, skipped };
}

export async function migrateShopifyProductToSupportProduct(
  admin: AdminApiContext,
  shopifyProduct: StoreProduct,
  existing: StoreProduct[],
): Promise<StoreProduct> {
  const already = existing.find(
    (product) =>
      product.handle === shopifyProduct.handle ||
      product.shopifyHandle === shopifyProduct.handle ||
      product.shopifyProductId === shopifyProduct.id,
  );
  if (already) return already;

  const handle = uniqueHandle(shopifyProduct.handle, existing);
  const created = await upsertSupportProduct(admin, handle, {
    title: shopifyProduct.title,
    handle,
    description: shopifyProduct.description,
    imageUrl: shopifyProduct.imageUrl,
    productUrl:
      shopifyProduct.onlineStoreUrl || `/products/${shopifyProduct.handle}`,
    shopifyProductId: shopifyProduct.id,
    shopifyHandle: shopifyProduct.handle,
    source: "shopify",
    published: !shopifyProduct.status || shopifyProduct.status === "ACTIVE",
    sortOrder: existing.length,
  });
  existing.push(created);
  return created;
}
