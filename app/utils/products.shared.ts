export interface StoreProduct {
  id: string;
  title: string;
  handle: string;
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

export function getSelectionIdsFromHandles(
  handles: string[],
  products: StoreProduct[],
): Array<{ id: string }> {
  const handleSet = new Set(handles);

  return products
    .filter((product) => handleSet.has(product.handle))
    .map((product) => ({ id: product.id }));
}
