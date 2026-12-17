export interface StoreProduct {
  id: string;
  title: string;
  handle: string;
  imageUrl?: string;
}

export interface ProductCardData {
  id: string;
  title: string;
  handle: string;
  imageUrl: string;
  contentCount: number;
}

export function parseProductHandles(value: string): string[] {
  return value
    .split(/[,，;；\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function formatProductHandles(handles: string[]): string {
  return handles.join(",");
}

export function getProductTitles(
  value: string,
  products: StoreProduct[],
): string[] {
  const productMap = new Map(products.map((product) => [product.handle, product.title]));

  return parseProductHandles(value).map(
    (handle) => productMap.get(handle) ?? handle,
  );
}

export function getSelectedProductLabels(
  value: string,
  products: StoreProduct[],
): Array<{ handle: string; title: string }> {
  const productMap = new Map(products.map((product) => [product.handle, product.title]));

  return parseProductHandles(value).map((handle) => ({
    handle,
    title: productMap.get(handle) ?? handle,
  }));
}

export function entryIncludesProduct(
  value: string,
  product: Pick<StoreProduct, "handle" | "title">,
): boolean {
  const tokens = parseProductHandles(value).map((token) => token.toLowerCase());
  if (tokens.length === 0) return false;

  const handle = product.handle.toLowerCase();
  const title = product.title.trim().toLowerCase();

  return tokens.some((token) => token === handle || token === title);
}

export function getSelectionIdsFromHandles(
  handles: string[],
  products: StoreProduct[],
): Array<{ id: string }> {
  const tokens = new Set(handles.map((handle) => handle.toLowerCase()));

  return products
    .filter(
      (product) =>
        tokens.has(product.handle.toLowerCase()) ||
        tokens.has(product.title.trim().toLowerCase()),
    )
    .map((product) => ({ id: product.id }));
}
