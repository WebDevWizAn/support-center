import type { AdminApiContext } from "@shopify/shopify-app-react-router/server";
import type {
  ShopifyCatalogProduct,
  ShopifyCatalogVariant,
  StoreProduct,
} from "./products.shared";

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
  variants?: {
    nodes?: Array<{
      id?: string | null;
      title?: string | null;
      sku?: string | null;
      image?: { url?: string | null } | null;
    } | null> | null;
  } | null;
}

function toCatalogProduct(node: ProductNode): ShopifyCatalogProduct {
  const variants: ShopifyCatalogVariant[] = (node.variants?.nodes ?? [])
    .filter((variant): variant is NonNullable<typeof variant> => Boolean(variant?.id))
    .map((variant) => ({
      id: variant.id ?? "",
      title: variant.title ?? "",
      sku: variant.sku ?? "",
      imageUrl: variant.image?.url ?? node.featuredImage?.url ?? "",
    }));

  return {
    id: node.id,
    title: node.title,
    handle: node.handle,
    description: node.description ?? "",
    status: node.status ?? "",
    onlineStoreUrl: node.onlineStoreUrl ?? "",
    imageUrl: node.featuredImage?.url ?? "",
    variants,
  };
}

export async function listShopifyCatalog(
  admin: AdminApiContext,
): Promise<ShopifyCatalogProduct[]> {
  const products: ShopifyCatalogProduct[] = [];
  let cursor: string | null = null;

  for (let page = 0; page < 20; page += 1) {
    const variables: { cursor: string | null } = { cursor };
    const response = await admin.graphql(
      `#graphql
        query SupportCenterShopifyCatalog($cursor: String) {
          products(first: 50, after: $cursor, sortKey: TITLE) {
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
              variants(first: 100) {
                nodes {
                  id
                  title
                  sku
                  image {
                    url
                  }
                }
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
      products.push(toCatalogProduct(node));
    }

    if (!connection?.pageInfo?.hasNextPage || !connection.pageInfo.endCursor) {
      break;
    }

    cursor = connection.pageInfo.endCursor;
  }

  return products;
}

export async function listStoreProducts(
  admin: AdminApiContext,
): Promise<StoreProduct[]> {
  const catalog = await listShopifyCatalog(admin);
  return catalog.map((product) => ({
    id: product.id,
    title: product.title,
    handle: product.handle,
    imageUrl: product.imageUrl,
    description: product.description,
    status: product.status,
    onlineStoreUrl: product.onlineStoreUrl,
    shopifyProductId: product.id,
    shopifyHandle: product.handle,
    source: "shopify",
  }));
}
