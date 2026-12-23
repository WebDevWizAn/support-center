import type { AdminApiContext } from "@shopify/shopify-app-react-router/server";
import type { Translator } from "../i18n/types";
import type { ContentTypeConfig } from "../models/content-types";
import { slugifyHandle } from "../models/content-types";
import { toRichTextFieldValue } from "./rich-text.shared";
import { listStoreProducts } from "./products.server";
import {
  encodeProductReferenceValue,
  formatProductHandles,
  isProductGid,
  LEGACY_PRODUCT_FIELD_KEY,
  parseProductTokens,
  PRODUCT_FIELD_KEY,
  resolveProductTokens,
} from "./products.shared";

export interface MetaobjectEntry {
  id: string;
  handle: string;
  updatedAt: string;
  fields: Record<string, string>;
  productIds?: string[];
  translationStatus?: "translated" | "missing";
}

interface GraphqlProductReference {
  id?: string | null;
  handle?: string | null;
}

interface GraphqlField {
  key: string;
  value: string | null;
  jsonValue: unknown;
  references?: {
    nodes?: Array<GraphqlProductReference | null> | null;
  } | null;
}

interface GraphqlMetaobjectNode {
  id: string;
  handle: string;
  updatedAt: string;
  fields: GraphqlField[];
}

const METAOBJECT_FIELDS_SELECTION = `
  key
  value
  jsonValue
  references(first: 50) {
    nodes {
      ... on Product {
        id
        handle
      }
    }
  }
`;

function fieldValue(field: GraphqlField): string {
  if (field.value != null && field.value !== "") {
    return field.value;
  }

  if (field.jsonValue == null) {
    return "";
  }

  if (typeof field.jsonValue === "string") {
    return field.jsonValue;
  }

  return JSON.stringify(field.jsonValue);
}

function referencedProducts(field: GraphqlField): GraphqlProductReference[] {
  return (field.references?.nodes ?? []).filter(
    (node): node is GraphqlProductReference => Boolean(node?.id || node?.handle),
  );
}

function normalizeMetaobject(node: GraphqlMetaobjectNode): MetaobjectEntry {
  const fields: Record<string, string> = {};
  let productIds: string[] = [];

  for (const field of node.fields) {
    if (field.key === PRODUCT_FIELD_KEY) {
      const references = referencedProducts(field);
      productIds = references
        .map((product) => product.id ?? "")
        .filter(Boolean);
      const handles = references
        .map((product) => product.handle ?? "")
        .filter(Boolean);

      if (handles.length > 0) {
        fields[PRODUCT_FIELD_KEY] = formatProductHandles(handles);
      } else if (productIds.length > 0) {
        fields[PRODUCT_FIELD_KEY] = formatProductHandles(productIds);
      } else {
        const tokens = parseProductTokens(fieldValue(field));
        productIds = tokens.filter(isProductGid);
        fields[PRODUCT_FIELD_KEY] = formatProductHandles(tokens);
      }
      continue;
    }

    fields[field.key] = fieldValue(field);
  }

  if (!fields[PRODUCT_FIELD_KEY] && fields[LEGACY_PRODUCT_FIELD_KEY]) {
    fields[PRODUCT_FIELD_KEY] = fields[LEGACY_PRODUCT_FIELD_KEY];
  }

  return {
    id: node.id,
    handle: node.handle,
    updatedAt: node.updatedAt,
    fields,
    productIds,
  };
}

async function encodeWritableFields(
  admin: AdminApiContext,
  fields: Array<{ key: string; value: string }>,
): Promise<Array<{ key: string; value: string }>> {
  const productsField = fields.find((field) => field.key === PRODUCT_FIELD_KEY);
  const legacyField = fields.find(
    (field) => field.key === LEGACY_PRODUCT_FIELD_KEY,
  );
  if (!productsField && !legacyField) {
    return fields;
  }

  const source = productsField?.value || legacyField?.value || "";
  const products = await listStoreProducts(admin);
  const resolved = resolveProductTokens(source, products);
  const encoded = encodeProductReferenceValue(source, products);
  const handles = formatProductHandles([
    ...resolved.products.map((product) => product.handle),
    ...resolved.unmatched,
  ]);

  return [
    ...fields.filter(
      (field) =>
        field.key !== PRODUCT_FIELD_KEY &&
        field.key !== LEGACY_PRODUCT_FIELD_KEY,
    ),
    { key: PRODUCT_FIELD_KEY, value: encoded },
    { key: LEGACY_PRODUCT_FIELD_KEY, value: handles },
  ];
}

function buildFieldInputs(
  config: ContentTypeConfig,
  formData: FormData,
  t: Translator,
): Array<{ key: string; value: string }> {
  const fields: Array<{ key: string; value: string }> = [];

  for (const field of config.fields) {
    if (field.inputType === "boolean") {
      fields.push({
        key: field.key,
        value: formData.get(field.key) === "on" ? "true" : "false",
      });
      continue;
    }

    const rawValue = formData.get(field.key);
    let value = typeof rawValue === "string" ? rawValue.trim() : "";

    if (field.inputType === "richtext" && value) {
      value = toRichTextFieldValue(value);
    }

    if (field.required && !value) {
      throw new Error(t("messages.fieldRequired", { label: field.label }));
    }

    fields.push({ key: field.key, value });
  }

  const videoUrl = fields.find((field) => field.key === "video_url")?.value ?? "";
  const fileUrl = fields.find((field) => field.key === "file_url")?.value ?? "";
  if (videoUrl && !isYoutubeUrl(videoUrl)) {
    throw new Error(t("messages.youtubeRequired"));
  }
  if (config.key === "firmware" && !videoUrl && !fileUrl) {
    throw new Error(t("messages.maintenanceMediaRequired"));
  }

  return fields;
}

function isYoutubeUrl(value: string): boolean {
  return /(?:youtube\.com\/(?:watch\?v=|embed\/)|youtu\.be\/)[^&?/]+/.test(value);
}

function buildHandle(config: ContentTypeConfig, formData: FormData): string {
  const explicitHandle = formData.get("handle");
  if (typeof explicitHandle === "string" && explicitHandle.trim()) {
    return slugifyHandle(explicitHandle);
  }

  const titleField = config.fields.find((field) =>
    ["question", "title"].includes(field.key),
  );
  const titleValue = titleField
    ? String(formData.get(titleField.key) ?? "")
    : "";
  const base = slugifyHandle(titleValue || config.key);
  const suffix = Date.now().toString(36);

  return `${base}-${suffix}`;
}

export async function listMetaobjects(
  admin: AdminApiContext,
  config: ContentTypeConfig,
): Promise<MetaobjectEntry[]> {
  const nodes: GraphqlMetaobjectNode[] = [];
  let cursor: string | null = null;

  for (let page = 0; page < 20; page += 1) {
    const response = await admin.graphql(
      `#graphql
        query SupportCenterListMetaobjects($type: String!, $cursor: String) {
          metaobjects(type: $type, first: 100, after: $cursor) {
            pageInfo {
              hasNextPage
              endCursor
            }
            nodes {
              id
              handle
              updatedAt
              fields {
                ${METAOBJECT_FIELDS_SELECTION}
              }
            }
          }
        }`,
      {
        variables: {
          type: config.metaobjectType,
          cursor,
        },
      },
    );

    const json = await response.json();
    const connection = json.data?.metaobjects;
    nodes.push(...((connection?.nodes ?? []) as GraphqlMetaobjectNode[]));

    if (!connection?.pageInfo?.hasNextPage || !connection.pageInfo.endCursor) {
      break;
    }

    cursor = connection.pageInfo.endCursor as string;
  }

  return nodes
    .map(normalizeMetaobject)
    .sort((a, b) => {
      const orderA = Number(a.fields.sort_order || 0);
      const orderB = Number(b.fields.sort_order || 0);

      if (orderA !== orderB) {
        return orderA - orderB;
      }

      return a.handle.localeCompare(b.handle);
    });
}

export async function findMetaobjectByHandle(
  admin: AdminApiContext,
  type: string,
  handle: string,
): Promise<MetaobjectEntry | null> {
  const response = await admin.graphql(
    `#graphql
      query SupportCenterMetaobjectByHandle($handle: MetaobjectHandleInput!) {
        metaobjectByHandle(handle: $handle) {
          id
          handle
          updatedAt
          fields {
            ${METAOBJECT_FIELDS_SELECTION}
          }
        }
      }`,
    {
      variables: {
        handle: { type, handle },
      },
    },
  );

  const json = await response.json();
  const node = json.data?.metaobjectByHandle as GraphqlMetaobjectNode | null;
  return node ? normalizeMetaobject(node) : null;
}

export async function upsertMetaobjectFields(
  admin: AdminApiContext,
  type: string,
  handle: string,
  fields: Array<{ key: string; value: string }>,
): Promise<{ entry: MetaobjectEntry; created: boolean }> {
  const writableFields = await encodeWritableFields(admin, fields);
  const existing = await findMetaobjectByHandle(admin, type, handle);

  if (existing) {
    const response = await admin.graphql(
      `#graphql
        mutation SupportCenterUpdateMetaobject($id: ID!, $metaobject: MetaobjectUpdateInput!) {
          metaobjectUpdate(id: $id, metaobject: $metaobject) {
            metaobject {
              id
              handle
              updatedAt
              fields {
                ${METAOBJECT_FIELDS_SELECTION}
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
          id: existing.id,
          metaobject: { fields: writableFields },
        },
      },
    );

    const json = await response.json();
    const userErrors = json.data?.metaobjectUpdate?.userErrors ?? [];
    if (userErrors.length > 0) {
      throw new Error(userErrors.map((error: { message: string }) => error.message).join(", "));
    }

    const node = json.data?.metaobjectUpdate?.metaobject as GraphqlMetaobjectNode;
    return { entry: normalizeMetaobject(node), created: false };
  }

  const response = await admin.graphql(
    `#graphql
      mutation SupportCenterCreateMetaobject($metaobject: MetaobjectCreateInput!) {
        metaobjectCreate(metaobject: $metaobject) {
          metaobject {
            id
            handle
            updatedAt
            fields {
              ${METAOBJECT_FIELDS_SELECTION}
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
        metaobject: {
          type,
          handle,
          fields: writableFields,
        },
      },
    },
  );

  const json = await response.json();
  const userErrors = json.data?.metaobjectCreate?.userErrors ?? [];
  if (userErrors.length > 0) {
    const raced = await findMetaobjectByHandle(admin, type, handle);
    if (raced) {
      return upsertMetaobjectFields(admin, type, handle, writableFields);
    }
    throw new Error(userErrors.map((error: { message: string }) => error.message).join(", "));
  }

  const node = json.data?.metaobjectCreate?.metaobject as GraphqlMetaobjectNode;
  return { entry: normalizeMetaobject(node), created: true };
}

export async function createMetaobject(
  admin: AdminApiContext,
  config: ContentTypeConfig,
  formData: FormData,
  t: Translator,
): Promise<MetaobjectEntry> {
  const fields = await encodeWritableFields(
    admin,
    buildFieldInputs(config, formData, t),
  );
  const handle = buildHandle(config, formData);

  const response = await admin.graphql(
    `#graphql
      mutation SupportCenterCreateMetaobject($metaobject: MetaobjectCreateInput!) {
        metaobjectCreate(metaobject: $metaobject) {
          metaobject {
            id
            handle
            updatedAt
            fields {
              ${METAOBJECT_FIELDS_SELECTION}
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
        metaobject: {
          type: config.metaobjectType,
          handle,
          fields,
        },
      },
    },
  );

  const json = await response.json();
  const userErrors = json.data?.metaobjectCreate?.userErrors ?? [];

  if (userErrors.length > 0) {
    throw new Error(userErrors.map((error: { message: string }) => error.message).join(", "));
  }

  const node = json.data?.metaobjectCreate?.metaobject as GraphqlMetaobjectNode;
  return normalizeMetaobject(node);
}

export async function updateMetaobject(
  admin: AdminApiContext,
  config: ContentTypeConfig,
  formData: FormData,
  t: Translator,
): Promise<MetaobjectEntry> {
  const id = String(formData.get("id") ?? "");
  if (!id) {
    throw new Error(t("messages.missingEntryId"));
  }

  const fields = await encodeWritableFields(
    admin,
    buildFieldInputs(config, formData, t),
  );

  const response = await admin.graphql(
    `#graphql
      mutation SupportCenterUpdateMetaobject($id: ID!, $metaobject: MetaobjectUpdateInput!) {
        metaobjectUpdate(id: $id, metaobject: $metaobject) {
          metaobject {
            id
            handle
            updatedAt
            fields {
              ${METAOBJECT_FIELDS_SELECTION}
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
        id,
        metaobject: { fields },
      },
    },
  );

  const json = await response.json();
  const userErrors = json.data?.metaobjectUpdate?.userErrors ?? [];

  if (userErrors.length > 0) {
    throw new Error(userErrors.map((error: { message: string }) => error.message).join(", "));
  }

  const node = json.data?.metaobjectUpdate?.metaobject as GraphqlMetaobjectNode;
  return normalizeMetaobject(node);
}

export async function updateMetaobjectFields(
  admin: AdminApiContext,
  id: string,
  fields: Array<{ key: string; value: string }>,
): Promise<void> {
  const response = await admin.graphql(
    `#graphql
      mutation SupportCenterPatchMetaobject($id: ID!, $metaobject: MetaobjectUpdateInput!) {
        metaobjectUpdate(id: $id, metaobject: $metaobject) {
          metaobject { id }
          userErrors { field message }
        }
      }`,
    {
      variables: {
        id,
        metaobject: { fields },
      },
    },
  );

  const json = await response.json();
  const userErrors = json.data?.metaobjectUpdate?.userErrors ?? [];
  if (userErrors.length > 0) {
    throw new Error(userErrors.map((error: { message: string }) => error.message).join(", "));
  }
}

export async function updateSortOrders(
  admin: AdminApiContext,
  ids: string[],
): Promise<void> {
  for (const [index, id] of ids.entries()) {
    const response = await admin.graphql(
      `#graphql
        mutation SupportCenterReorderMetaobject($id: ID!, $metaobject: MetaobjectUpdateInput!) {
          metaobjectUpdate(id: $id, metaobject: $metaobject) {
            metaobject { id }
            userErrors { field message }
          }
        }`,
      {
        variables: {
          id,
          metaobject: {
            fields: [{ key: "sort_order", value: String(index) }],
          },
        },
      },
    );

    const json = await response.json();
    const userErrors = json.data?.metaobjectUpdate?.userErrors ?? [];
    if (userErrors.length > 0) {
      throw new Error(userErrors.map((error: { message: string }) => error.message).join(", "));
    }
  }
}

export async function deleteMetaobject(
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
      mutation SupportCenterDeleteMetaobject($id: ID!) {
        metaobjectDelete(id: $id) {
          deletedId
          userErrors {
            field
            message
          }
        }
      }`,
    {
      variables: { id },
    },
  );

  const json = await response.json();
  const userErrors = json.data?.metaobjectDelete?.userErrors ?? [];

  if (userErrors.length > 0) {
    throw new Error(userErrors.map((error: { message: string }) => error.message).join(", "));
  }
}

export async function countMetaobjectsByType(
  admin: AdminApiContext,
  config: ContentTypeConfig,
): Promise<number> {
  const entries = await listMetaobjects(admin, config);
  return entries.length;
}
