import type { AdminApiContext } from "@shopify/shopify-app-react-router/server";
import type { StoreProduct } from "./products.shared";

export type { StoreProduct } from "./products.shared";
export {
  formatProductHandles,
  getProductTitles,
  parseProductHandles,
} from "./products.shared";

interface ProductNode {
  id: string;
  title: string;
  handle: string;
  description?: string | null;
  status?: string | null;
  onlineStoreUrl?: string | null;
  featuredImage?: { url?: string | null } | null;
}

export async function listStoreProducts(
  admin: AdminApiContext,
): Promise<StoreProduct[]> {
  const products: StoreProduct[] = [];
  let cursor: string | null = null;

  for (let page = 0; page < 10; page += 1) {
    const variables: { cursor: string | null } = { cursor };
    const response = await admin.graphql(
      `#graphql
        query SupportCenterStoreProducts($cursor: String) {
          products(first: 100, after: $cursor, sortKey: TITLE) {
            pageInfo {
              hasNextPage
              endCursor
            }
            nodes {
              id
              title
              handle
              description
              status
              onlineStoreUrl
              featuredImage {
                url
              }
            }
          }
        }`,
      { variables },
    );

    const json = (await response.json()) as {
      data?: {
        products?: {
          pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
          nodes?: ProductNode[];
        };
      };
    };
    const connection = json.data?.products;
    const nodes = (connection?.nodes ?? []) as ProductNode[];

    for (const node of nodes) {
      products.push({
        id: node.id,
        title: node.title,
        handle: node.handle,
        imageUrl: node.featuredImage?.url ?? "",
        description: node.description ?? "",
        status: node.status ?? "",
        onlineStoreUrl: node.onlineStoreUrl ?? "",
      });
    }

    if (!connection?.pageInfo?.hasNextPage || !connection.pageInfo.endCursor) {
      break;
    }

    cursor = connection.pageInfo.endCursor;
  }

  return products;
}
