const SHOPIFY_CDN_HOSTS = [/(^|\.)cdn\.shopify\.com$/i, /(^|\.)shopifycdn\.com$/i];

export function decodeHtmlUrl(value: string): string {
  return value.replace(/&amp;/gi, "&").trim();
}

export function resolveHtmlUrl(value: string, origin: string): string | null {
  const decoded = decodeHtmlUrl(value);
  if (!decoded || decoded.startsWith("data:") || decoded.startsWith("blob:")) {
    return null;
  }

  try {
    return new URL(decoded, origin).href;
  } catch {
    return null;
  }
}

export function isShopifyCdnUrl(value: string): boolean {
  try {
    const url = new URL(value);
    if (SHOPIFY_CDN_HOSTS.some((pattern) => pattern.test(url.hostname))) {
      return true;
    }
    return /\/cdn\/shop\//i.test(url.pathname);
  } catch {
    return false;
  }
}

function collectSrcsetUrls(srcset: string, origin: string, urls: Set<string>) {
  for (const candidate of srcset.split(",")) {
    const src = candidate.trim().split(/\s+/)[0];
    const resolved = src ? resolveHtmlUrl(src, origin) : null;
    if (resolved && !isShopifyCdnUrl(resolved)) {
      urls.add(resolved);
    }
  }
}

export function extractHtmlImageUrls(html: string, origin: string): string[] {
  const urls = new Set<string>();
  const imgPattern = /<img\b[^>]*>/gi;
  let match: RegExpExecArray | null;

  while ((match = imgPattern.exec(html))) {
    const tag = match[0] ?? "";
    const src = tag.match(/\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const rawSrc = src?.[1] ?? src?.[2] ?? src?.[3] ?? "";
    const resolved = rawSrc ? resolveHtmlUrl(rawSrc, origin) : null;
    if (resolved && !isShopifyCdnUrl(resolved)) {
      urls.add(resolved);
    }

    const srcset = tag.match(/\bsrcset\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    const rawSrcset = srcset?.[1] ?? srcset?.[2] ?? "";
    if (rawSrcset) {
      collectSrcsetUrls(rawSrcset, origin, urls);
    }
  }

  return [...urls];
}

function rewriteSrcset(
  srcset: string,
  urlMap: Map<string, string>,
  origin: string,
): string {
  return srcset
    .split(",")
    .map((candidate) => {
      const trimmed = candidate.trim();
      if (!trimmed) return trimmed;
      const [src, ...rest] = trimmed.split(/\s+/);
      const resolved = src ? resolveHtmlUrl(src, origin) : null;
      const next = (resolved && urlMap.get(resolved)) || urlMap.get(src) || src;
      return [next, ...rest].join(" ");
    })
    .join(", ");
}

export function rewriteHtmlImageUrls(
  html: string,
  urlMap: Map<string, string>,
  origin: string,
): string {
  return html.replace(/<img\b[^>]*>/gi, (tag) => {
    let nextTag = tag.replace(
      /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i,
      (full, doubleQuoted, singleQuoted, unquoted) => {
        const rawSrc = doubleQuoted ?? singleQuoted ?? unquoted ?? "";
        const resolved = resolveHtmlUrl(rawSrc, origin);
        const next =
          (resolved && urlMap.get(resolved)) || urlMap.get(rawSrc) || null;
        if (!next) return full;
        if (doubleQuoted != null) return `src="${next}"`;
        if (singleQuoted != null) return `src='${next}'`;
        return `src="${next}"`;
      },
    );

    nextTag = nextTag.replace(
      /\bsrcset\s*=\s*(?:"([^"]*)"|'([^']*)')/i,
      (full, doubleQuoted, singleQuoted) => {
        const rawSrcset = doubleQuoted ?? singleQuoted ?? "";
        if (!rawSrcset) return full;
        const rewritten = rewriteSrcset(rawSrcset, urlMap, origin);
        return doubleQuoted != null
          ? `srcset="${rewritten}"`
          : `srcset='${rewritten}'`;
      },
    );

    return nextTag;
  });
}

export function importedImageKey(sourceUrl: string): string {
  try {
    const url = new URL(sourceUrl);
    const lastSegment = url.pathname.split("/").filter(Boolean).pop() ?? "";
    if (/^[A-Za-z0-9_-]{6,}$/.test(lastSegment) && !lastSegment.includes(".")) {
      return lastSegment.toLowerCase();
    }
  } catch {
    // Fall through to a hash of the full URL.
  }

  let hash = 2166136261;
  for (let index = 0; index < sourceUrl.length; index += 1) {
    hash ^= sourceUrl.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }

  return (hash >>> 0).toString(16).padStart(8, "0");
}

function htmlMediaPattern(): RegExp {
  return /<img\b[^>]*\/?>|<iframe\b[^>]*>[\s\S]*?<\/iframe>|<video\b[^>]*>[\s\S]*?<\/video>|<video\b[^>]*\/?>/gi;
}

function htmlMediaPlaceholderPattern(): RegExp {
  return /\[\[\s*HC_MEDIA_(\d+)\s*\]\]/gi;
}

function htmlMediaSrc(tag: string): string {
  const match = tag.match(/\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
  return decodeHtmlUrl(match?.[1] ?? match?.[2] ?? match?.[3] ?? "");
}

export function extractHtmlMediaTags(html: string): string[] {
  return [...html.matchAll(htmlMediaPattern())].map((match) => match[0] ?? "");
}

export function protectHtmlMedia(html: string): { html: string; media: string[] } {
  const media: string[] = [];
  const next = html.replace(htmlMediaPattern(), (tag) => {
    const token = `[[HC_MEDIA_${media.length}]]`;
    media.push(tag);
    return token;
  });
  return { html: next, media };
}

export function restoreProtectedHtmlMedia(html: string, media: string[]): string {
  if (media.length === 0) return html;
  return html.replace(htmlMediaPlaceholderPattern(), (full, index) => {
    const tag = media[Number(index)];
    return tag ?? full;
  });
}

function htmlAttr(tag: string, name: string): string {
  const match = tag.match(
    new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"),
  );
  return (match?.[1] ?? match?.[2] ?? match?.[3] ?? "").trim();
}

function htmlStyleWidth(tag: string): string {
  const style = htmlAttr(tag, "style");
  return style.match(/(?:^|;)\s*width\s*:\s*([^;]+)/i)?.[1]?.trim() ?? "";
}

function normalizeMediaSize(value: string): string {
  return value.trim().replace(/px$/i, "").toLowerCase();
}

function mediaDisplayWidth(tag: string): string {
  return htmlStyleWidth(tag) || htmlAttr(tag, "width");
}

function shouldRepairMediaFromSource(sourceTag: string, targetTag: string): boolean {
  const sourceDisplay = mediaDisplayWidth(sourceTag);
  if (!sourceDisplay) return false;

  const targetDisplay = mediaDisplayWidth(targetTag);
  if (!targetDisplay) return true;
  if (normalizeMediaSize(targetDisplay) === normalizeMediaSize(sourceDisplay)) {
    return false;
  }

  const sourceIntrinsic = htmlAttr(sourceTag, "width");
  return Boolean(
    sourceIntrinsic &&
      normalizeMediaSize(targetDisplay) === normalizeMediaSize(sourceIntrinsic) &&
      normalizeMediaSize(sourceDisplay) !== normalizeMediaSize(sourceIntrinsic),
  );
}

function mapTranslatedMediaFromSource(
  sourceHtml: string,
  translatedHtml: string,
  replaceTag: (sourceTag: string, targetTag: string) => string,
): string {
  const sourceMedia = extractHtmlMediaTags(sourceHtml);
  if (sourceMedia.length === 0 || !translatedHtml) return translatedHtml;

  const unused = [...sourceMedia];
  return translatedHtml.replace(htmlMediaPattern(), (tag) => {
    const src = htmlMediaSrc(tag);
    if (!src) return tag;
    const matchIndex = unused.findIndex((item) => htmlMediaSrc(item) === src);
    if (matchIndex < 0) return tag;
    const [matched] = unused.splice(matchIndex, 1);
    return matched ? replaceTag(matched, tag) : tag;
  });
}

export function restoreHtmlMediaFromSource(
  sourceHtml: string,
  translatedHtml: string,
): string {
  return mapTranslatedMediaFromSource(
    sourceHtml,
    translatedHtml,
    (sourceTag) => sourceTag,
  );
}

export function repairHtmlMediaSizingFromSource(
  sourceHtml: string,
  translatedHtml: string,
): string {
  return mapTranslatedMediaFromSource(
    sourceHtml,
    translatedHtml,
    (sourceTag, targetTag) =>
      shouldRepairMediaFromSource(sourceTag, targetTag) ? sourceTag : targetTag,
  );
}

export function importedImageFilename(sourceUrl: string): string {
  const key = importedImageKey(sourceUrl);
  try {
    const extension = new URL(sourceUrl).pathname.match(
      /\.(png|jpe?g|gif|webp|svg)$/i,
    )?.[0];
    if (extension) {
      return `zd-${key}${extension.toLowerCase()}`;
    }
  } catch {
    // Keep the stable key when the source is not a valid URL.
  }

  return `zd-${key}`;
}
