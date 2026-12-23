import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import { isContentShop } from "../utils/sites.shared";

function graphqlError(payload: unknown): string | null {
  if (!payload || typeof payload !== "object" || !("errors" in payload)) return null;
  const errors = (payload as { errors?: { message?: string }[] }).errors;
  return errors?.[0]?.message ?? null;
}

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  if (!isContentShop(session.shop)) {
    return Response.json({ error: "replica_read_only" }, { status: 403 });
  }
  const formData = await request.formData();
  const intent = formData.get("intent")?.toString();

  /* ------------------------------------------------------------- */
  /*  第一步：创建 Shopify Staged Upload 目标，获取直传凭证           */
  /* ------------------------------------------------------------- */
  if (intent === "stagedUploadsCreate") {
    const filename = formData.get("filename")?.toString() || "";
    const mimeType = formData.get("mimeType")?.toString() || "";
    const fileSize = formData.get("fileSize")?.toString() || "0";
    const resource = mimeType.startsWith("image") ? "IMAGE" : (mimeType.startsWith("video") ? "VIDEO" : "FILE");

    const response = await admin.graphql(
      `#graphql
      mutation stagedUploadsCreate($input: [StagedUploadInput!]!) {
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
        variables: {
          input: [
            {
              resource,
              filename,
              mimeType,
              fileSize,
              httpMethod: "POST"
            }
          ]
        }
      }
    );

    const resJson = await response.json();
    const stagedError = graphqlError(resJson);
    if (stagedError) {
      return Response.json({ error: stagedError }, { status: 500 });
    }
    return Response.json(resJson.data.stagedUploadsCreate);
  }

  /* ------------------------------------------------------------- */
  /*  第二步：在 Shopify 文件管理系统内注册已上传的文件资源          */
  /* ------------------------------------------------------------- */
  if (intent === "fileCreate") {
    const resourceUrl = formData.get("resourceUrl")?.toString() || "";
    const mimeType = formData.get("mimeType")?.toString() || "";
    const filename = formData.get("filename")?.toString() || "";
    const isImage = mimeType.startsWith("image");
    const isVideo = mimeType.startsWith("video");

    const fileInput = isImage ? {
      contentType: "IMAGE",
      originalSource: resourceUrl,
      alt: filename
    } : (isVideo ? {
      contentType: "VIDEO",
      originalSource: resourceUrl
    } : {
      contentType: "FILE",
      originalSource: resourceUrl
    });

    const response = await admin.graphql(
      `#graphql
      mutation fileCreate($files: [FileCreateInput!]!) {
        fileCreate(files: $files) {
          files {
            id
            fileStatus
            fileErrors {
              message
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
          files: [fileInput]
        }
      }
    );

    const resJson = await response.json();
    const createError = graphqlError(resJson);
    if (createError) {
      return Response.json({ error: createError }, { status: 500 });
    }
    return Response.json(resJson.data.fileCreate);
  }

  /* ------------------------------------------------------------- */
  /*  第三步：轮询文件的生成状态，一旦就绪返回对应的 CDN URL        */
  /* ------------------------------------------------------------- */
  if (intent === "fileQuery") {
    const fileId = formData.get("fileId")?.toString() || "";
    const response = await admin.graphql(
      `#graphql
      query getFile($id: ID!) {
        node(id: $id) {
          ... on File {
            id
            fileStatus
          }
          ... on MediaImage {
            image {
              url
            }
          }
          ... on GenericFile {
            url
          }
          ... on Video {
            originalSource {
              url
            }
          }
        }
      }`,
      {
        variables: { id: fileId }
      }
    );

    const resJson = await response.json();
    const queryError = graphqlError(resJson);
    if (queryError) {
      return Response.json({ error: queryError }, { status: 500 });
    }
    const node = resJson.data.node;
    let fileUrl = "";
    if (node) {
      if (node.image?.url) fileUrl = node.image.url;
      else if (node.url) fileUrl = node.url;
      else if (node.originalSource?.url) fileUrl = node.originalSource.url;
    }
    // 保持对客户端返回 status 字段，方便客户端逻辑统一使用 READY 判断
    return Response.json({ status: node?.fileStatus, url: fileUrl });
  }

  if (intent === "filesList") {
    const after = formData.get("after")?.toString() || null;
    const query = formData.get("query")?.toString() || "";
    const fileTypeFilter = formData.get("fileTypeFilter")?.toString() || ""; // 接收强类型过滤参数

    const response = await admin.graphql(
      `#graphql
      query getFiles($first: Int!, $after: String, $query: String) {
        files(first: $first, after: $after, query: $query, sortKey: CREATED_AT, reverse: true) {
          edges {
            node {
              __typename
              id
              fileStatus
              createdAt
              alt
              ... on MediaImage {
                image {
                  url
                }
              }
              ... on GenericFile {
                url
              }
              ... on Video {
                originalSource {
                  url
                }
                preview {
                  image {
                    url
                  }
                }
              }
            }
          }
          pageInfo {
            hasNextPage
            endCursor
          }
        }
      }`,
      {
        variables: {
          first: 80, // 拉取 80 个以获得充足的过滤基数
          after,
          query: query || undefined
        }
      }
    );

    const resJson = await response.json();
    const listError = graphqlError(resJson);
    if (listError) {
      return Response.json({ error: listError }, { status: 500 });
    }
    const filesData = resJson.data?.files || { edges: [], pageInfo: { hasNextPage: false } };

    // 后端进行 __typename 强类型物理拦截过滤
    let filteredEdges = filesData.edges || [];
    if (fileTypeFilter === "image") {
      filteredEdges = filteredEdges.filter((edge: any) => edge.node.__typename === "MediaImage");
    } else if (fileTypeFilter === "video") {
      filteredEdges = filteredEdges.filter((edge: any) => edge.node.__typename === "Video");
    }

    // 截取前 24 个返回，保证每次拉取饱满且干净
    const finalEdges = filteredEdges.slice(0, 24);

    return Response.json({
      edges: finalEdges,
      pageInfo: {
        hasNextPage: filesData.pageInfo?.hasNextPage || false,
        endCursor: filesData.pageInfo?.endCursor || null
      }
    });
  }

  return Response.json({ error: "Invalid intent" }, { status: 400 });
};
