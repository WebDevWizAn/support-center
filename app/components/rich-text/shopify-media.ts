export interface MediaFile {
  id: string;
  url: string;
  previewUrl: string;
  alt: string;
}

interface ShopifyFileNode {
  id?: string;
  url?: string;
  alt?: string;
  image?: { url?: string };
  originalSource?: { url?: string };
  preview?: { image?: { url?: string } };
}

interface MediaPage {
  files: MediaFile[];
  hasNextPage: boolean;
  endCursor: string | null;
}

function errorMessage(value: unknown, fallback: string): string {
  if (!value || typeof value !== "object") return fallback;
  const record = value as { error?: string; userErrors?: { message?: string }[] };
  return record.userErrors?.[0]?.message || record.error || fallback;
}

async function readJson(response: Response, fallback: string): Promise<unknown> {
  const text = await response.text();
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error(fallback);
  }
}

export async function listShopifyMedia(
  type: "image" | "video",
  search: string,
  cursor: string | null,
): Promise<MediaPage> {
  let query = type === "image" ? "media_type:IMAGE" : "media_type:VIDEO";
  if (search.trim()) {
    query += ` AND (filename:*${search}* OR alt:*${search}*)`;
  }

  const body = new FormData();
  body.append("intent", "filesList");
  body.append("fileTypeFilter", type);
  body.append("query", query);
  if (cursor) body.append("after", cursor);

  const response = await fetch("/app/upload", {
    method: "POST",
    body,
    credentials: "include",
  });
  const data = (await readJson(response, "媒体库加载失败")) as {
    error?: string;
    edges?: { node?: ShopifyFileNode }[];
    pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
  };
  if (!response.ok || data.error) {
    throw new Error(data.error || "媒体库加载失败");
  }

  const files = (data.edges ?? []).map((edge) => {
    const node = edge.node ?? {};
    let url = "";
    let previewUrl = "";
    if (node.image?.url) {
      url = node.image.url;
      previewUrl = node.image.url;
    } else if (node.url) {
      url = node.url;
      previewUrl = node.url;
    } else if (node.originalSource?.url) {
      url = node.originalSource.url;
      previewUrl = node.preview?.image?.url || "";
    }
    return {
      id: node.id || url,
      url,
      previewUrl,
      alt: node.alt || "",
    };
  }).filter((file) => file.url);

  return {
    files,
    hasNextPage: Boolean(data.pageInfo?.hasNextPage),
    endCursor: data.pageInfo?.endCursor ?? null,
  };
}

export async function uploadFileToShopify(file: File): Promise<string> {
  const signForm = new FormData();
  signForm.set("intent", "stagedUploadsCreate");
  signForm.set("filename", file.name);
  signForm.set("mimeType", file.type);
  signForm.set("fileSize", file.size.toString());

  const signResponse = await fetch("/app/upload", {
    method: "POST",
    body: signForm,
    credentials: "include",
  });
  const signData = (await readJson(signResponse, "获取上传凭证失败")) as {
    error?: string;
    userErrors?: { message?: string }[];
    stagedTargets?: {
      url?: string;
      resourceUrl?: string;
      parameters?: { name?: string; value?: string }[];
    }[];
  };
  if (!signResponse.ok || signData.error || signData.userErrors?.length) {
    throw new Error(errorMessage(signData, "获取上传凭证失败"));
  }
  const target = signData.stagedTargets?.[0];
  if (!target?.url || !target.resourceUrl) {
    throw new Error("获取上传凭证失败");
  }

  const uploadForm = new FormData();
  for (const parameter of target.parameters ?? []) {
    if (!parameter.name) continue;
    uploadForm.append(parameter.name, parameter.value ?? "");
  }
  uploadForm.append("file", file);

  const uploadResponse = await fetch(target.url, { method: "POST", body: uploadForm });
  if (!uploadResponse.ok) throw new Error("文件上传失败");

  const registerForm = new FormData();
  registerForm.set("intent", "fileCreate");
  registerForm.set("resourceUrl", target.resourceUrl);
  registerForm.set("mimeType", file.type);
  registerForm.set("filename", file.name);

  const registerResponse = await fetch("/app/upload", {
    method: "POST",
    body: registerForm,
    credentials: "include",
  });
  const registerData = (await readJson(registerResponse, "Shopify 资源注册失败")) as {
    error?: string;
    userErrors?: { message?: string }[];
    files?: { id?: string }[];
  };
  if (!registerResponse.ok || registerData.error) {
    throw new Error(errorMessage(registerData, "Shopify 资源注册失败"));
  }
  if (registerData.userErrors?.length) {
    throw new Error(errorMessage(registerData, "Shopify 资源注册失败"));
  }
  const fileId = registerData.files?.[0]?.id;
  if (!fileId) throw new Error("Shopify 资源注册失败");

  for (let attempt = 0; attempt < 60; attempt += 1) {
    const queryForm = new FormData();
    queryForm.set("intent", "fileQuery");
    queryForm.set("fileId", fileId);
    const queryResponse = await fetch("/app/upload", {
      method: "POST",
      body: queryForm,
      credentials: "include",
    });
    const queryData = (await readJson(queryResponse, "Shopify 处理文件失败")) as {
      status?: string;
      url?: string;
    };
    if (queryData.status === "READY" && queryData.url) return queryData.url;
    if (queryData.status === "FAILED") throw new Error("Shopify 处理文件失败");
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }

  throw new Error("Shopify 处理超时");
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("文件读取失败"));
    };
    reader.onerror = () => reject(reader.error ?? new Error("文件读取失败"));
    reader.readAsDataURL(file);
  });
}
