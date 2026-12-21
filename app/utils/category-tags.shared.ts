export function parseCategoryTags(value: string | null | undefined): string[] {
  const raw = String(value ?? "").trim();
  if (!raw) return [];

  if (raw.startsWith("[")) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        return uniqueTags(parsed.map((item) => String(item ?? "")));
      }
    } catch {
      // Fall through to the legacy single-tag value.
    }
  }

  return uniqueTags([raw]);
}

export function serializeCategoryTags(tags: string[]): string {
  const unique = uniqueTags(tags);
  if (unique.length === 0) return "";
  if (unique.length === 1) return unique[0];
  return JSON.stringify(unique);
}

export function formatCategoryTags(value: string | null | undefined): string {
  return parseCategoryTags(value).join(", ");
}

export function mapCategoryTags(
  value: string | null | undefined,
  translatedByDefault: Map<string, string>,
): string {
  const tags = parseCategoryTags(value);
  if (tags.length === 0) return String(value ?? "");
  return serializeCategoryTags(
    tags.map((tag) => translatedByDefault.get(tag) ?? tag),
  );
}

function uniqueTags(tags: string[]): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];

  for (const tag of tags) {
    const name = tag.trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    unique.push(name);
  }

  return unique;
}
