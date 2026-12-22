import type { AdminApiContext } from "@shopify/shopify-app-react-router/server";
import {
  importedImageFilename,
  isShopifyCdnUrl,
} from "./html-images.shared";

interface GraphqlErrorPayload {
  errors?: { message?: string }[];
}

interface FileNode {
  id?: string;
  alt?: string | null;
  fileStatus?: string;
  image?: { url?: string | null } | null;
  url?: string | null;
}

const FILE_CREATE_CHUNK = 10;
const FILE_POLL_ATTEMPTS = 10;
const FILE_POLL_DELAY_MS = 400;

function graphqlError(payload: unknown): string | null {
  if (!payload || typeof payload !== "object" || !("errors" in payload)) {
    return null;
  }
  const errors = (payload as GraphqlErrorPayload).errors;
  return errors?.[0]?.message ?? null;
}

function fileCdnUrl(node: FileNode | null | undefined): string {
  return node?.image?.url || node?.url || "";
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function adminGraphql<T>(
  admin: AdminApiContext,
  query: string,
  variables?: Record<string, unknown>,
): Promise<T> {
  const response = await admin.graphql(
    query,
    variables ? { variables } : undefined,
  );
  const json = (await response.json()) as GraphqlErrorPayload & { data?: T };
  const error = graphqlError(json);
  if (error) {
    throw new Error(error);
  }
  if (!json.data) {
    throw new Error("shopify_files_failed");
  }
  return json.data;
}

export async function loadImportedImageCache(
  admin: AdminApiContext,
): Promise<Map<string, string>> {
  const uploaded = new Map<string, string>();
  let cursor: string | null = null;

  for (let page = 0; page < 10; page += 1) {
    const data: {
      files?: {
        pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
        edges?: { node?: FileNode | null }[];
      };
    } = await adminGraphql<{
      files?: {
        pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
        edges?: { node?: FileNode | null }[];
      };
    }>(
      admin,
      `#graphql
        query SupportCenterImportedImages($cursor: String) {
          files(first: 100, after: $cursor, query: "filename:zd-*") {
            pageInfo {
              hasNextPage
              endCursor
            }
            edges {
              node {
                ... on MediaImage {
                  id
                  alt
                  fileStatus
                  image {
                    url
                  }
                }
              }
            }
          }
        }`,
      { cursor },
    );

    for (const edge of data.files?.edges ?? []) {
      const node = edge.node;
      const url = fileCdnUrl(node);
      if (node?.alt && url && node.fileStatus === "READY") {
        uploaded.set(node.alt, url);
      }
    }

    if (!data.files?.pageInfo?.hasNextPage || !data.files.pageInfo.endCursor) {
      break;
    }
    cursor = data.files.pageInfo.endCursor;
  }

  return uploaded;
}

async function pollFiles(
  admin: AdminApiContext,
  fileIds: string[],
): Promise<Map<string, string>> {
  const ready = new Map<string, string>();
  if (fileIds.length === 0) {
    return ready;
  }

  for (let attempt = 0; attempt < FILE_POLL_ATTEMPTS; attempt += 1) {
    const data = await adminGraphql<{
      nodes?: Array<FileNode | null>;
    }>(
      admin,
      `#graphql
        query SupportCenterFileStatus($ids: [ID!]!) {
          nodes(ids: $ids) {
            ... on File {
              id
              fileStatus
            }
            ... on MediaImage {
              id
              fileStatus
              image {
                url
              }
            }
            ... on GenericFile {
              id
              fileStatus
              url
            }
          }
        }`,
      { ids: fileIds },
    );

    let pending = 0;
    for (const node of data.nodes ?? []) {
      if (!node?.id) continue;
      if (node.fileStatus === "FAILED") {
        throw new Error("image_upload_failed");
      }
      const url = fileCdnUrl(node);
      if (node.fileStatus === "READY" && url) {
        ready.set(node.id, url);
      } else {
        pending += 1;
      }
    }

    if (pending === 0 && ready.size === fileIds.length) {
      return ready;
    }

    await sleep(FILE_POLL_DELAY_MS);
  }

  throw new Error("image_upload_timeout");
}

async function createFilesFromSources(
  admin: AdminApiContext,
  sources: string[],
): Promise<Map<string, string>> {
  const created = new Map<string, string>();

  for (let index = 0; index < sources.length; index += FILE_CREATE_CHUNK) {
    const chunk = sources.slice(index, index + FILE_CREATE_CHUNK);
    const data = await adminGraphql<{
      fileCreate?: {
        files?: Array<FileNode | null>;
        userErrors?: { message?: string }[];
      };
    }>(
      admin,
      `#graphql
        mutation SupportCenterFileCreate($files: [FileCreateInput!]!) {
          fileCreate(files: $files) {
            files {
              id
              fileStatus
              alt
              ... on MediaImage {
                image {
                  url
                }
              }
              ... on GenericFile {
                url
              }
            }
            userErrors {
              field
              message
            }
          }
        }`,
      {
        files: chunk.map((source) => ({
          alt: source,
          contentType: "IMAGE",
          originalSource: source,
          filename: importedImageFilename(source),
          duplicateResolutionMode: "REPLACE",
        })),
      },
    );

    const userErrors = data.fileCreate?.userErrors ?? [];
    if (userErrors.length > 0) {
      throw new Error(
        userErrors.map((error) => error.message).filter(Boolean).join(", ") ||
          "image_upload_failed",
      );
    }

    const pendingIds: string[] = [];
    const sourceById = new Map<string, string>();

    chunk.forEach((source, chunkIndex) => {
      const file = data.fileCreate?.files?.[chunkIndex];
      if (!file?.id) {
        throw new Error("image_upload_failed");
      }
      sourceById.set(file.id, source);
      const url = fileCdnUrl(file);
      if (file.fileStatus === "READY" && url) {
        created.set(source, url);
      } else {
        pendingIds.push(file.id);
      }
    });

    const polled = await pollFiles(admin, pendingIds);
    for (const [fileId, url] of polled) {
      const source = sourceById.get(fileId);
      if (source) {
        created.set(source, url);
      }
    }
  }

  return created;
}

function mimeExtension(mimeType: string): string {
  if (mimeType.includes("png")) return "png";
  if (mimeType.includes("webp")) return "webp";
  if (mimeType.includes("gif")) return "gif";
  if (mimeType.includes("svg")) return "svg";
  return "jpg";
}

async function uploadRemoteImageFallback(
  admin: AdminApiContext,
  source: string,
): Promise<string> {
  const download = await fetch(source);
  if (!download.ok) {
    throw new Error("image_upload_failed");
  }

  const mimeType = download.headers.get("content-type")?.split(";")[0]?.trim() || "image/jpeg";
  if (!mimeType.startsWith("image/")) {
    throw new Error("image_upload_failed");
  }

  const bytes = new Uint8Array(await download.arrayBuffer());
  const filename = `${importedImageFilename(source)}.${mimeExtension(mimeType)}`;

  const staged = await adminGraphql<{
    stagedUploadsCreate?: {
      stagedTargets?: Array<{
        url?: string;
        resourceUrl?: string;
        parameters?: { name?: string; value?: string }[];
      }>;
      userErrors?: { message?: string }[];
    };
  }>(
    admin,
    `#graphql
      mutation SupportCenterStagedUploadsCreate($input: [StagedUploadInput!]!) {
        stagedUploadsCreate(input: $input) {
          stagedTargets {
            url
            resourceUrl
            parameters {
              name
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
      input: [
        {
          resource: "IMAGE",
          filename,
          mimeType,
          fileSize: String(bytes.byteLength),
          httpMethod: "POST",
        },
      ],
    },
  );

  const stagedErrors = staged.stagedUploadsCreate?.userErrors ?? [];
  if (stagedErrors.length > 0) {
    throw new Error(
      stagedErrors.map((error) => error.message).filter(Boolean).join(", ") ||
        "image_upload_failed",
    );
  }

  const target = staged.stagedUploadsCreate?.stagedTargets?.[0];
  if (!target?.url || !target.resourceUrl) {
    throw new Error("image_upload_failed");
  }

  const formData = new FormData();
  for (const parameter of target.parameters ?? []) {
    if (!parameter.name) continue;
    formData.append(parameter.name, parameter.value ?? "");
  }
  formData.append(
    "file",
    new Blob([bytes], { type: mimeType }),
    filename,
  );

  const uploadResponse = await fetch(target.url, {
    method: "POST",
    body: formData,
  });
  if (!uploadResponse.ok) {
    throw new Error("image_upload_failed");
  }

  const created = await adminGraphql<{
    fileCreate?: {
      files?: Array<FileNode | null>;
      userErrors?: { message?: string }[];
    };
  }>(
    admin,
    `#graphql
      mutation SupportCenterFileCreateFromStaged($files: [FileCreateInput!]!) {
        fileCreate(files: $files) {
          files {
            id
            fileStatus
            alt
            ... on MediaImage {
              image {
                url
              }
            }
          }
          userErrors {
            field
            message
          }
        }
      }`,
    {
      files: [
        {
          alt: source,
          contentType: "IMAGE",
          originalSource: target.resourceUrl,
          filename,
          duplicateResolutionMode: "REPLACE",
        },
      ],
    },
  );

  const createErrors = created.fileCreate?.userErrors ?? [];
  if (createErrors.length > 0) {
    throw new Error(
      createErrors.map((error) => error.message).filter(Boolean).join(", ") ||
        "image_upload_failed",
    );
  }

  const file = created.fileCreate?.files?.[0];
  if (!file?.id) {
    throw new Error("image_upload_failed");
  }

  const readyUrl = fileCdnUrl(file);
  if (file.fileStatus === "READY" && readyUrl) {
    return readyUrl;
  }

  const polled = await pollFiles(admin, [file.id]);
  const url = polled.get(file.id);
  if (!url) {
    throw new Error("image_upload_failed");
  }
  return url;
}

export async function ensureShopCdnImages(
  admin: AdminApiContext,
  sourceUrls: string[],
  cache: Map<string, string>,
): Promise<Map<string, string>> {
  const uniqueSources = [...new Set(sourceUrls)].filter(
    (url) => url && !isShopifyCdnUrl(url),
  );

  const missing = uniqueSources.filter((source) => !cache.has(source));
  if (missing.length === 0) {
    return cache;
  }

  const toCreate = missing.filter((source) => !cache.has(source));
  if (toCreate.length === 0) {
    return cache;
  }

  try {
    const created = await createFilesFromSources(admin, toCreate);
    for (const [source, url] of created) {
      cache.set(source, url);
    }
  } catch {
    for (const source of toCreate) {
      if (cache.has(source)) continue;
      const url = await uploadRemoteImageFallback(admin, source);
      cache.set(source, url);
    }
  }

  const unresolved = toCreate.filter((source) => !cache.get(source));
  if (unresolved.length > 0) {
    throw new Error("image_upload_failed");
  }

  return cache;
}
