const API_VERSION = "2026-10";

const product = {key: "product_model", input: "products", label: "适用产品"};
const category = {key: "category", input: "category", label: "标签"};
const sort = {key: "sort_order", input: "number", label: "排序"};
const published = {key: "published", input: "boolean", label: "发布"};

export const CONTENT_TYPES = [
  {
    key: "faq",
    metaobjectType: "$app:faq",
    heading: "常见问题",
    singular: "FAQ",
    description: "管理帮助中心中展示的常见问题。",
    listField: "question",
    fields: [
      product,
      category,
      {key: "question", input: "text", label: "问题", required: true},
      {key: "answer", input: "richtext", label: "回答", required: true},
      sort,
      published,
    ],
  },
  {
    key: "video_tutorial",
    metaobjectType: "$app:video_tutorial",
    heading: "视频教程",
    singular: "视频教程",
    description: "管理嵌入帮助中心的视频教程。",
    listField: "title",
    fields: [
      product,
      category,
      {key: "title", input: "text", label: "标题", required: true},
      {key: "description", input: "textarea", label: "描述"},
      {key: "video_url", input: "url", label: "视频链接", required: true},
      {key: "thumbnail_url", input: "url", label: "封面链接"},
      sort,
      published,
    ],
  },
  {
    key: "tutorial",
    metaobjectType: "$app:tutorial",
    heading: "图文教程",
    singular: "教程",
    description: "管理分步骤图文教程。",
    listField: "title",
    fields: [
      product,
      category,
      {key: "title", input: "text", label: "标题", required: true},
      {key: "body", input: "html", label: "正文", required: true},
      sort,
      published,
    ],
  },
  {
    key: "troubleshooting",
    metaobjectType: "$app:troubleshooting",
    heading: "故障排查",
    singular: "故障排查",
    description: "管理常见问题排查与解决方案。",
    listField: "title",
    fields: [
      product,
      category,
      {key: "title", input: "text", label: "标题", required: true},
      {key: "body", input: "richtext", label: "正文", required: true},
      sort,
      published,
    ],
  },
  {
    key: "manual",
    metaobjectType: "$app:manual",
    heading: "产品手册",
    singular: "手册",
    description: "管理可下载的产品手册与文档。",
    listField: "title",
    fields: [
      product,
      category,
      {key: "title", input: "text", label: "标题", required: true},
      {key: "description", input: "textarea", label: "描述"},
      {key: "file_url", input: "url", label: "文件链接", required: true},
      {key: "version", input: "text", label: "版本"},
      sort,
      published,
    ],
  },
  {
    key: "firmware",
    metaobjectType: "$app:firmware",
    heading: "固件下载",
    singular: "固件",
    description: "管理固件下载与更新说明。",
    listField: "title",
    fields: [
      product,
      category,
      {key: "title", input: "text", label: "标题", required: true},
      {key: "version", input: "text", label: "版本", required: true},
      {key: "file_url", input: "url", label: "文件链接", required: true},
      {key: "release_notes", input: "richtext", label: "更新说明"},
      {key: "compatible_products", input: "textarea", label: "兼容产品"},
      sort,
      published,
    ],
  },
  {
    key: "category",
    metaobjectType: "$app:category",
    heading: "标签",
    singular: "标签",
    description: "管理帮助中心内容的标签，用于标记文章。",
    listField: "name",
    fields: [
      {key: "name", input: "text", label: "名称", required: true},
      {key: "description", input: "textarea", label: "描述"},
      sort,
      published,
    ],
  },
];

export const NAV_TYPES = CONTENT_TYPES.filter((type) => type.key !== "category");

const TYPE_PATHS = {
  faq: "/content/faq",
  video_tutorial: "/content/videos",
  tutorial: "/content/tutorials",
  troubleshooting: "/content/troubleshooting",
  manual: "/content/manuals",
  firmware: "/content/firmware",
  category: "/categories",
};

const SEGMENT_KEYS = Object.fromEntries(
  Object.entries(TYPE_PATHS).map(([key, path]) => [path.split("/").pop(), key]),
);

export function findType(key) {
  const resolved = SEGMENT_KEYS[key] ?? key;
  return CONTENT_TYPES.find((type) => type.key === resolved) ?? null;
}

export function contentPath(key, productHandle = "") {
  const path = TYPE_PATHS[key] ?? "/";
  if (!productHandle || key === "category") return path;
  return `${path}?product=${encodeURIComponent(productHandle)}`;
}

const LIST_QUERY = `#graphql
  query SupportHomeList($type: String!) {
    metaobjects(type: $type, first: 100, reverse: true) {
      nodes {
        id
        handle
        fields { key value }
      }
    }
  }
`;

const CREATE_MUTATION = `#graphql
  mutation SupportHomeCreate($metaobject: MetaobjectCreateInput!) {
    metaobjectCreate(metaobject: $metaobject) {
      metaobject { id }
      userErrors { message }
    }
  }
`;

const UPDATE_MUTATION = `#graphql
  mutation SupportHomeUpdate($id: ID!, $metaobject: MetaobjectUpdateInput!) {
    metaobjectUpdate(id: $id, metaobject: $metaobject) {
      metaobject { id }
      userErrors { message }
    }
  }
`;

const DELETE_MUTATION = `#graphql
  mutation SupportHomeDelete($id: ID!) {
    metaobjectDelete(id: $id) {
      deletedId
      userErrors { message }
    }
  }
`;

export async function listEntries(config) {
  const data = await adminQuery(LIST_QUERY, {type: config.metaobjectType});
  return (data.metaobjects?.nodes ?? [])
    .map(normalizeEntry)
    .sort((left, right) => {
      const order = Number(left.fields.sort_order || 0) - Number(right.fields.sort_order || 0);
      return order || left.handle.localeCompare(right.handle);
    });
}

export async function saveEntry(config, id, values, originals) {
  const fields = config.fields.map((field) => ({
    key: field.key,
    value: storedValue(field, values[field.key] ?? "", originals[field.key] ?? ""),
  }));
  const missing = config.fields.find((field) => field.required && !fields.find((item) => item.key === field.key)?.value);
  if (missing) {
    throw new Error(`${missing.label}为必填项。`);
  }

  if (id) {
    const data = await adminQuery(UPDATE_MUTATION, {id, metaobject: {fields}});
    throwOnErrors(data.metaobjectUpdate?.userErrors);
    return;
  }

  const data = await adminQuery(CREATE_MUTATION, {
    metaobject: {
      type: config.metaobjectType,
      handle: buildHandle(config, values),
      fields,
    },
  });
  throwOnErrors(data.metaobjectCreate?.userErrors);
}

export async function deleteEntry(id) {
  const data = await adminQuery(DELETE_MUTATION, {id});
  throwOnErrors(data.metaobjectDelete?.userErrors);
}

export function emptyValues(config) {
  return Object.fromEntries(
    config.fields.map((field) => [
      field.key,
      field.input === "boolean" ? "true" : "",
    ]),
  );
}

export function editorValues(config, entry) {
  return Object.fromEntries(
    config.fields.map((field) => [field.key, editorText(field, entry.fields[field.key] ?? "")]),
  );
}

export function displayText(field, value, products = []) {
  if (field.input === "boolean") return value === "true" ? "已发布" : "草稿";
  if (field.input === "products") {
    const titles = selectedProductLabels(value, products).map((item) => item.title);
    return truncate(titles.join(", "));
  }
  const text = editorText(field, value).replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
  return truncate(text);
}

function truncate(text) {
  if (!text) return "—";
  return text.length > 60 ? `${text.slice(0, 60)}…` : text;
}

export function parseProductHandles(value) {
  return String(value ?? "")
    .split(/[,，;；\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function entryIncludesProduct(value, product) {
  const tokens = parseProductHandles(value).map((token) => token.toLowerCase());
  if (tokens.length === 0 || !product) return false;
  const handle = product.handle.toLowerCase();
  const title = product.title.trim().toLowerCase();
  return tokens.some((token) => token === handle || token === title);
}

export function selectedProductLabels(value, products) {
  const productMap = new Map(products.map((product) => [product.handle.toLowerCase(), product]));
  const titleMap = new Map(products.map((product) => [product.title.trim().toLowerCase(), product]));
  return parseProductHandles(value).map((token) => {
    const product = productMap.get(token.toLowerCase()) ?? titleMap.get(token.toLowerCase());
    return {handle: product?.handle ?? token, title: product?.title ?? token};
  });
}

export function tableColumns(config) {
  const columns = [];
  const added = new Set();
  const listField = config.fields.find((field) => field.key === config.listField);
  if (listField) {
    columns.push(listField);
    added.add(listField.key);
  }
  for (const field of config.fields) {
    if (added.has(field.key) || field.key === "sort_order" || field.key === "published") continue;
    if (columns.length >= 4) break;
    columns.push(field);
    added.add(field.key);
  }
  const published = config.fields.find((field) => field.key === "published");
  if (published) columns.push(published);
  return columns;
}

export async function pickProducts(current, products) {
  const tokens = new Set(parseProductHandles(current).map((item) => item.toLowerCase()));
  const selectionIds = products
    .filter(
      (product) =>
        tokens.has(product.handle.toLowerCase()) || tokens.has(product.title.trim().toLowerCase()),
    )
    .map((product) => ({id: product.id}));
  const selected = await shopify.resourcePicker({
    type: "product",
    multiple: true,
    action: "select",
    selectionIds,
  });
  if (!selected) return current;
  return selected.map((product) => product.handle).filter(Boolean).join(",");
}

let workspaceCache = null;

export function clearWorkspace() {
  workspaceCache = null;
}

export function loadWorkspace() {
  if (!workspaceCache) {
    workspaceCache = fetchWorkspace().catch((error) => {
      workspaceCache = null;
      throw error;
    });
  }
  return workspaceCache;
}

async function fetchWorkspace() {
  const [products, categories, groups] = await Promise.all([
    listProducts(),
    listEntries(findType("category")),
    Promise.all(NAV_TYPES.map(async (type) => ({...type, entries: await listEntries(type)}))),
  ]);
  return {products, categories, groups};
}

async function listProducts() {
  const products = [];
  let cursor = null;
  for (let page = 0; page < 10; page += 1) {
    const data = await adminQuery(
      `#graphql
        query SupportHomeProducts($cursor: String) {
          products(first: 100, after: $cursor, sortKey: TITLE) {
            pageInfo { hasNextPage endCursor }
            nodes { id title handle featuredImage { url } }
          }
        }`,
      {cursor},
    );
    const connection = data.products;
    for (const node of connection?.nodes ?? []) {
      products.push({
        id: node.id,
        title: node.title,
        handle: node.handle,
        imageUrl: node.featuredImage?.url ?? "",
      });
    }
    if (!connection?.pageInfo?.hasNextPage || !connection.pageInfo.endCursor) break;
    cursor = connection.pageInfo.endCursor;
  }
  return products;
}

function normalizeEntry(node) {
  const fields = {};
  for (const field of node.fields ?? []) {
    fields[field.key] = field.value ?? "";
  }
  return {id: node.id, handle: node.handle, fields};
}

function editorText(field, raw) {
  if (field.input === "richtext") return richTextToPlain(raw);
  return raw ?? "";
}

function storedValue(field, text, original) {
  if (field.input === "boolean") return text === "true" ? "true" : "false";
  if (field.input === "number") return String(text ?? "").trim();
  const next = String(text ?? "").trim();
  if (field.input !== "richtext") return next;
  if (!next) return "";
  if (original && isRichText(original) && richTextToPlain(original) === next) return original;
  return plainTextToRichText(next);
}

function richTextToPlain(value) {
  const trimmed = String(value ?? "").trim();
  if (!isRichText(trimmed)) return trimmed;
  const document = JSON.parse(trimmed);
  return walk(document).replace(/\n+$/g, "");
}

function walk(node) {
  if (!node || typeof node !== "object") return "";
  if (node.type === "text") return node.value ?? "";
  const children = Array.isArray(node.children) ? node.children.map(walk) : [];
  if (node.type === "paragraph" || node.type === "heading") return `${children.join("")}\n`;
  return children.join("");
}

function isRichText(value) {
  try {
    const document = JSON.parse(value);
    return document?.type === "root" && Array.isArray(document.children);
  } catch {
    return false;
  }
}

function plainTextToRichText(value) {
  return JSON.stringify({
    type: "root",
    children: value.split(/\r?\n/).map((line) => ({
      type: "paragraph",
      children: [{type: "text", value: line}],
    })),
  });
}

function buildHandle(config, values) {
  const titleField = config.fields.find((field) => field.key === "question" || field.key === "title");
  const source = titleField ? values[titleField.key] : config.key;
  const base = String(source || config.key)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || config.key;
  return `${base}-${Date.now().toString(36)}`;
}

function throwOnErrors(userErrors) {
  if (userErrors?.length) {
    throw new Error(userErrors.map((error) => error.message).join("\n"));
  }
}

async function adminQuery(query, variables) {
  const result = await shopify.query(query, {variables, version: API_VERSION});
  const messages = (result.errors ?? []).map((error) => error.message).filter(Boolean);
  if (messages.length > 0) throw new Error(messages.join("\n"));
  return result.data ?? {};
}
