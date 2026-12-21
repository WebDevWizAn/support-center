const API_VERSION = "2026-10";

const product = {key: "product_model", input: "products", label: "适用产品"};
const category = {key: "category", input: "category", label: "标签"};
const sort = {key: "sort_order", input: "number", label: "排序"};
const published = {key: "published", input: "boolean", label: "发布"};

export const CONTENT_TYPES = [
  {
    key: "faq",
    metaobjectType: "$app:faq",
    heading: "FAQs",
    singular: "FAQ",
    description: "编写带图片和文字的常见问题。",
    listField: "question",
    fields: [
      product,
      category,
      {key: "question", input: "text", label: "问题", required: true},
      {key: "answer_html", input: "html", label: "回答", required: true},
      sort,
      published,
    ],
  },
  {
    key: "video_tutorial",
    metaobjectType: "$app:video_tutorial",
    heading: "Getting Started",
    singular: "Getting Started",
    description: "添加 YouTube 入门视频。",
    listField: "title",
    fields: [
      product,
      category,
      {key: "title", input: "text", label: "标题", required: true},
      {key: "video_url", input: "url", label: "YouTube 链接", required: true},
      sort,
      published,
    ],
  },
  {
    key: "tutorial",
    metaobjectType: "$app:tutorial",
    heading: "Operation & Features",
    singular: "Operation & Features",
    description: "编写带图片或 YouTube 视频的操作说明。",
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
    heading: "Troubleshooting",
    singular: "Troubleshooting",
    description: "编写带图片或 YouTube 视频的排障文章。",
    listField: "title",
    fields: [
      product,
      category,
      {key: "title", input: "text", label: "标题", required: true},
      {key: "body_html", input: "html", label: "正文", required: true},
      sort,
      published,
    ],
  },
  {
    key: "manual",
    metaobjectType: "$app:manual",
    heading: "User manual",
    singular: "User manual",
    description: "上传用户手册 PDF。",
    listField: "title",
    fields: [
      product,
      category,
      {key: "title", input: "text", label: "标题", required: true},
      {key: "file_url", input: "file", label: "PDF 文档", required: true},
      sort,
      published,
    ],
  },
  {
    key: "firmware",
    metaobjectType: "$app:firmware",
    heading: "Maintenance",
    singular: "Maintenance",
    description: "添加维护视频或 SOP PDF。",
    listField: "title",
    fields: [
      product,
      category,
      {key: "title", input: "text", label: "标题", required: true},
      {key: "video_url", input: "url", label: "YouTube 链接"},
      {key: "file_url", input: "file", label: "SOP PDF"},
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

const NAV_ORDER = [
  "video_tutorial",
  "tutorial",
  "troubleshooting",
  "firmware",
  "faq",
  "manual",
];

export const NAV_TYPES = NAV_ORDER.map((key) =>
  CONTENT_TYPES.find((type) => type.key === key),
).filter(Boolean);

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
  const videoUrl = fields.find((item) => item.key === "video_url")?.value ?? "";
  const fileUrl = fields.find((item) => item.key === "file_url")?.value ?? "";
  if (videoUrl && !isYoutubeUrl(videoUrl)) {
    throw new Error("请输入有效的 YouTube 链接。");
  }
  if (config.key === "firmware" && !videoUrl && !fileUrl) {
    throw new Error("请填写 YouTube 链接或上传 SOP PDF。");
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

export async function reorderEntries(ids) {
  for (const [index, id] of ids.entries()) {
    const data = await adminQuery(UPDATE_MUTATION, {
      id,
      metaobject: {fields: [{key: "sort_order", value: String(index)}]},
    });
    throwOnErrors(data.metaobjectUpdate?.userErrors);
  }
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
    config.fields.map((field) => {
      const raw = entry.fields[field.key] ?? "";
      const fallback =
        !raw && field.key === "answer_html"
          ? entry.fields.answer ?? ""
          : !raw && field.key === "body_html"
            ? entry.fields.body ?? ""
            : raw;
      return [field.key, editorText(field, fallback)];
    }),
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
  if ((field.input === "richtext" || field.input === "html") && isRichText(raw)) {
    return richTextToHtml(raw);
  }
  return raw ?? "";
}

function richTextToHtml(value) {
  const trimmed = String(value ?? "").trim();
  if (!isRichText(trimmed)) return trimmed;
  const document = JSON.parse(trimmed);
  return (document.children ?? [])
    .map((node) => {
      const text = walk(node).replace(/\n+$/g, "");
      return text ? `<p>${escapeHtml(text)}</p>` : "";
    })
    .join("");
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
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

export function isYoutubeUrl(value) {
  return /(?:youtube\.com\/(?:watch\?v=|embed\/)|youtu\.be\/)[^&?/]+/.test(String(value ?? ""));
}

export function youtubeEmbedUrl(value) {
  const text = String(value ?? "");
  const match = text.match(/(?:youtube\.com\/(?:watch\?v=|embed\/)|youtu\.be\/)([^&?/]+)/);
  return match ? `https://www.youtube.com/embed/${match[1]}` : "";
}

export async function uploadShopifyImage(file) {
  const staged = await adminQuery(
    `#graphql
      mutation SupportHomeStagedUpload($input: [StagedUploadInput!]!) {
        stagedUploadsCreate(input: $input) {
          stagedTargets {
            url
            resourceUrl
            parameters { name value }
          }
          userErrors { message }
        }
      }`,
    {
      input: [
        {
          resource: "IMAGE",
          filename: file.name,
          mimeType: file.type || "image/jpeg",
          fileSize: String(file.size),
          httpMethod: "POST",
        },
      ],
    },
  );
  throwOnErrors(staged.stagedUploadsCreate?.userErrors);
  const target = staged.stagedUploadsCreate?.stagedTargets?.[0];
  if (!target?.url || !target.resourceUrl) {
    throw new Error("获取上传凭证失败");
  }

  const uploadForm = new FormData();
  for (const parameter of target.parameters ?? []) {
    if (parameter?.name) uploadForm.append(parameter.name, parameter.value ?? "");
  }
  uploadForm.append("file", file);
  const uploadResponse = await fetch(target.url, {method: "POST", body: uploadForm});
  if (!uploadResponse.ok) throw new Error("图片上传失败");

  const created = await adminQuery(
    `#graphql
      mutation SupportHomeFileCreate($files: [FileCreateInput!]!) {
        fileCreate(files: $files) {
          files { id fileStatus }
          userErrors { message }
        }
      }`,
    {
      files: [
        {
          contentType: "IMAGE",
          originalSource: target.resourceUrl,
          alt: file.name,
        },
      ],
    },
  );
  throwOnErrors(created.fileCreate?.userErrors);
  const fileId = created.fileCreate?.files?.[0]?.id;
  if (!fileId) throw new Error("Shopify 资源注册失败");

  for (let attempt = 0; attempt < 30; attempt += 1) {
    const queried = await adminQuery(
      `#graphql
        query SupportHomeFile($id: ID!) {
          node(id: $id) {
            ... on File { id fileStatus }
            ... on MediaImage { image { url } }
          }
        }`,
      {id: fileId},
    );
    const node = queried.node;
    if (node?.fileStatus === "READY" && node.image?.url) return node.image.url;
    if (node?.fileStatus === "FAILED") throw new Error("Shopify 处理图片失败");
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }

  throw new Error("Shopify 处理超时");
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
