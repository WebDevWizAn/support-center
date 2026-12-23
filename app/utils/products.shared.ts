export interface StoreProduct {
  id: string;
  title: string;
  handle: string;
  imageUrl?: string;
  description?: string;
  status?: string;
  onlineStoreUrl?: string;
}

export interface ProductCardData {
  id: string;
  title: string;
  handle: string;
  imageUrl: string;
  contentCount: number;
}

export function getProductNumericId(id: string): string {
  const match = String(id).match(/(\d+)(?:\?.*)?$/);
  return match?.[1] ?? id;
}

export function productMatchesSearch(
  product: Pick<StoreProduct, "id" | "title" | "handle">,
  query: string,
): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;

  const numericId = getProductNumericId(product.id).toLowerCase();
  return (
    product.title.toLowerCase().includes(needle) ||
    product.handle.toLowerCase().includes(needle) ||
    product.id.toLowerCase().includes(needle) ||
    numericId.includes(needle)
  );
}

export function findProductByExactId(
  products: StoreProduct[],
  query: string,
): StoreProduct | undefined {
  const needle = query.trim().toLowerCase();
  if (!needle) return undefined;

  return products.find((product) => {
    const numericId = getProductNumericId(product.id).toLowerCase();
    return product.id.toLowerCase() === needle || numericId === needle;
  });
}

export const PRODUCT_FIELD_KEY = "products";
export const LEGACY_PRODUCT_FIELD_KEY = "product_model";

export function parseProductHandles(value: string): string[] {
  return value
    .split(/[,，;；\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function parseProductTokens(value: string): string[] {
  const trimmed = value.trim();
  if (!trimmed) return [];

  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (Array.isArray(parsed)) {
        return parsed
          .map((item) => String(item ?? "").trim())
          .filter(Boolean);
      }
    } catch {
      // Fall through to delimiter parsing for legacy text values.
    }
  }

  return parseProductHandles(trimmed);
}

export function isProductGid(value: string): boolean {
  return /^gid:\/\/shopify\/Product\/\d+$/i.test(value.trim());
}

export function formatProductReferenceValue(ids: string[]): string {
  return JSON.stringify([...new Set(ids.filter(Boolean))]);
}

export function findProductByToken(
  token: string,
  products: StoreProduct[],
): StoreProduct | undefined {
  const needle = token.trim();
  if (!needle) return undefined;

  const lower = needle.toLowerCase();
  const numericId = getProductNumericId(needle).toLowerCase();

  const byId = products.find((product) => {
    const productId = product.id.toLowerCase();
    return (
      productId === lower ||
      getProductNumericId(product.id).toLowerCase() === numericId
    );
  });
  if (byId) return byId;

  const byHandle = products.find(
    (product) => product.handle.toLowerCase() === lower,
  );
  if (byHandle) return byHandle;

  const titleMatches = products.filter(
    (product) => product.title.trim().toLowerCase() === lower,
  );
  return titleMatches.length === 1 ? titleMatches[0] : undefined;
}

export function resolveProductTokens(
  value: string,
  products: StoreProduct[],
): {
  products: StoreProduct[];
  unmatched: string[];
} {
  const resolved: StoreProduct[] = [];
  const unmatched: string[] = [];
  const seen = new Set<string>();

  for (const token of parseProductTokens(value)) {
    const product = findProductByToken(token, products);
    if (!product) {
      unmatched.push(token);
      continue;
    }
    if (seen.has(product.id)) continue;
    seen.add(product.id);
    resolved.push(product);
  }

  return { products: resolved, unmatched };
}

export function encodeProductReferenceValue(
  value: string,
  products: StoreProduct[],
): string {
  return formatProductReferenceValue(
    resolveProductTokens(value, products).products.map((product) => product.id),
  );
}

export function productAssociationValue(
  fields: Record<string, string>,
): string {
  return fields[PRODUCT_FIELD_KEY] || fields[LEGACY_PRODUCT_FIELD_KEY] || "";
}

export function resolveStorefrontProductHandles(
  fields: Record<string, string>,
  products: StoreProduct[],
  productIds: string[] = [],
): string {
  const tokens = [
    ...parseProductTokens(fields[PRODUCT_FIELD_KEY] ?? ""),
    ...parseProductTokens(fields[LEGACY_PRODUCT_FIELD_KEY] ?? ""),
    ...productIds,
  ];
  if (tokens.length === 0) return "";

  const resolved = resolveProductTokens(tokens.join(","), products);
  const handles: string[] = [];
  const seen = new Set<string>();

  for (const product of resolved.products) {
    const key = product.handle.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    handles.push(product.handle);
  }

  for (const token of resolved.unmatched) {
    if (!token || isProductGid(token) || /^\d+$/.test(token)) continue;
    const key = token.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    handles.push(token);
  }

  return formatProductHandles(handles);
}

export function formatProductHandles(handles: string[]): string {
  return handles.join(",");
}

export function getProductTitles(
  value: string,
  products: StoreProduct[],
): string[] {
  return parseProductTokens(value).map((token) => {
    const product = findProductByToken(token, products);
    return product?.title ?? token;
  });
}

export function getSelectedProductLabels(
  value: string,
  products: StoreProduct[],
): Array<{ handle: string; title: string }> {
  return parseProductTokens(value).map((token) => {
    const product = findProductByToken(token, products);
    return {
      handle: product?.handle ?? token,
      title: product?.title ?? token,
    };
  });
}

export function entryIncludesProduct(
  value: string,
  product: Pick<StoreProduct, "handle" | "title"> & { id?: string },
): boolean {
  const tokens = parseProductTokens(value).map((token) => token.toLowerCase());
  if (tokens.length === 0) return false;

  const handle = product.handle.toLowerCase();
  const title = product.title.trim().toLowerCase();
  const id = product.id?.toLowerCase() ?? "";
  const numericId = product.id ? getProductNumericId(product.id).toLowerCase() : "";

  return tokens.some(
    (token) =>
      token === handle ||
      token === title ||
      (id !== "" && token === id) ||
      (numericId !== "" && token === numericId) ||
      (numericId !== "" && getProductNumericId(token).toLowerCase() === numericId),
  );
}

export function getSelectionIdsFromHandles(
  handles: string[],
  products: StoreProduct[],
): Array<{ id: string }> {
  return resolveProductTokens(handles.join(","), products).products.map(
    (product) => ({ id: product.id }),
  );
}
