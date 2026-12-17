export function productContentPath(handle: string): string {
  const params = new URLSearchParams({ product: handle });
  return `/app/content?${params.toString()}`;
}
