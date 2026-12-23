import type { AdminApiContext } from "@shopify/shopify-app-react-router/server";
import type { ContentGroup } from "./product-content.server";
import {
  entryIncludesProduct,
  productAssociationValue,
  type StoreProduct,
} from "./products.shared";

export const HELP_CENTER_PRODUCTS_METAFIELD_KEY = "help_center_products";

export interface HelpCenterCatalogProduct {
  handle: string;
  title: string;
  description: string;
  imageUrl: string;
  url: string;
  storefrontVisible: boolean;
}

function truncateDescription(value: string): string {
  const text = value.replace(/\s+/g, " ").trim();
  if (text.length <= 220) return text;
  return `${text.slice(0, 217)}...`;
}

function isStorefrontVisible(product: StoreProduct): boolean {
  if (product.status && product.status !== "ACTIVE") return false;
  return Boolean(product.onlineStoreUrl);
}

export function buildHelpCenterCatalog(
  products: StoreProduct[],
  groups: ContentGroup[],
): HelpCenterCatalogProduct[] {
  return products
    .filter((product) =>
      groups.some((group) =>
        group.entries.some((entry) =>
          entryIncludesProduct(productAssociationValue(entry.fields), product),
        ),
      ),
    )
    .map((product) => ({
      handle: product.handle,
      title: product.title,
      description: truncateDescription(product.description ?? ""),
      imageUrl: product.imageUrl ?? "",
      url: product.onlineStoreUrl || `/products/${product.handle}`,
      storefrontVisible: isStorefrontVisible(product),
    }))
    .sort((left, right) => left.title.localeCompare(right.title));
}

export async function syncHelpCenterCatalog(
  admin: AdminApiContext,
  products: StoreProduct[],
  groups: ContentGroup[],
): Promise<void> {
  const catalog = buildHelpCenterCatalog(products, groups);
  const nextValue = JSON.stringify(catalog);

  const shopResponse = await admin.graphql(
    `#graphql
      query SupportCenterHelpCenterCatalogShop {
        shop {
          id
          catalog: metafield(key: "help_center_products") {
            jsonValue
          }
        }
      }`,
  );
  const shopJson = (await shopResponse.json()) as {
    data?: {
      shop?: {
        id?: string;
        catalog?: { jsonValue?: unknown } | null;
      };
    };
  };
  const shopId = shopJson.data?.shop?.id;
  if (!shopId) return;

  const currentValue = JSON.stringify(shopJson.data?.shop?.catalog?.jsonValue ?? null);
  if (currentValue === nextValue) return;

  const response = await admin.graphql(
    `#graphql
      mutation SupportCenterSetHelpCenterCatalog($metafields: [MetafieldsSetInput!]!) {
        metafieldsSet(metafields: $metafields) {
          userErrors {
            field
            message
          }
        }
      }`,
    {
      variables: {
        metafields: [
          {
            ownerId: shopId,
            key: HELP_CENTER_PRODUCTS_METAFIELD_KEY,
            type: "json",
            value: nextValue,
          },
        ],
      },
    },
  );
  const json = (await response.json()) as {
    data?: {
      metafieldsSet?: {
        userErrors?: Array<{ message: string }>;
      };
    };
  };
  const userErrors = json.data?.metafieldsSet?.userErrors ?? [];
  if (userErrors.length > 0) {
    throw new Error(userErrors.map((error) => error.message).join(", "));
  }
}
