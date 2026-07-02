import type { AdminApiContext } from "@shopify/shopify-app-react-router/server";
import type { StoreProduct } from "./products.shared";

export type { StoreProduct } from "./products.shared";
export {
  formatProductHandles,
  getProductTitles,
  parseProductHandles,
} from "./products.shared";

export async function listStoreProducts(
  admin: AdminApiContext,
): Promise<StoreProduct[]> {
  const response = await admin.graphql(
    `#graphql
      query SupportCenterStoreProducts {
        products(first: 250, sortKey: TITLE) {
          nodes {
            id
            title
            handle
          }
        }
      }`,
  );

  const json = await response.json();
  const nodes = json.data?.products?.nodes ?? [];

  return nodes.map((node: { id: string; title: string; handle: string }) => ({
    id: node.id,
    title: node.title,
    handle: node.handle,
  }));
}
