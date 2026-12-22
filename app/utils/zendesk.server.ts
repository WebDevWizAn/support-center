export interface ZendeskCategory {
  id: number;
  name: string;
  description: string;
  locale: string;
}

export interface ZendeskSection {
  id: number;
  name: string;
  description: string;
  category_id: number;
  position: number;
}

export interface ZendeskArticle {
  id: number;
  title: string;
  body: string | null;
  draft: boolean;
  locale: string;
  section_id: number;
  position: number;
  html_url: string;
  label_names?: string[];
}

export interface ZendeskHelpCenterSnapshot {
  origin: string;
  locale: string;
  locales: string[];
  defaultLocale: string;
  categories: ZendeskCategory[];
  sections: ZendeskSection[];
  articles: ZendeskArticle[];
}

interface ZendeskClientOptions {
  origin: string;
  locale: string;
  accessToken?: string;
}

const PRIVATE_HOSTS = new Set(["localhost", "127.0.0.1", "0.0.0.0", "::1"]);

function isPrivateHostname(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (PRIVATE_HOSTS.has(host) || host.endsWith(".local")) {
    return true;
  }

  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) {
    const parts = host.split(".").map(Number);
    return (
      parts[0] === 10 ||
      parts[0] === 127 ||
      (parts[0] === 192 && parts[1] === 168) ||
      (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31)
    );
  }

  return false;
}

export function resolveZendeskOrigin(input: string): string {
  const raw = input.trim();
  if (!raw) {
    throw new Error("missing_url");
  }

  const withProtocol = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  const url = new URL(withProtocol);

  if (url.protocol !== "https:") {
    throw new Error("https_required");
  }

  if (isPrivateHostname(url.hostname)) {
    throw new Error("invalid_host");
  }

  return url.origin;
}

export function resolveZendeskLocale(input: string | null | undefined): string {
  const locale = String(input ?? "")
    .trim()
    .toLowerCase();
  return locale || "en-us";
}

function authHeaders(accessToken?: string): HeadersInit {
  const headers: Record<string, string> = {
    Accept: "application/json",
  };

  if (accessToken?.trim()) {
    headers.Authorization = `Bearer ${accessToken.trim()}`;
  }

  return headers;
}

async function fetchZendeskJson<T>(
  url: string,
  accessToken?: string,
): Promise<T> {
  const response = await fetch(url, {
    headers: authHeaders(accessToken),
  });

  if (response.status === 401 || response.status === 403) {
    throw new Error("auth_required");
  }

  if (response.status === 404) {
    throw new Error("not_found");
  }

  if (response.status === 429) {
    throw new Error("rate_limited");
  }

  if (!response.ok) {
    throw new Error(`zendesk_http_${response.status}`);
  }

  return (await response.json()) as T;
}

async function paginate<T>(
  startUrl: string,
  key: string,
  accessToken?: string,
): Promise<T[]> {
  const items: T[] = [];
  let nextUrl: string | null = startUrl;

  while (nextUrl) {
    const page: Record<string, unknown> = await fetchZendeskJson(
      nextUrl,
      accessToken,
    );
    const chunk = page[key];
    if (Array.isArray(chunk)) {
      items.push(...(chunk as T[]));
    }
    nextUrl = typeof page.next_page === "string" ? page.next_page : null;
  }

  return items;
}

export async function loadZendeskHelpCenter(
  options: ZendeskClientOptions,
): Promise<ZendeskHelpCenterSnapshot> {
  const origin = resolveZendeskOrigin(options.origin);
  const locale = resolveZendeskLocale(options.locale);
  const apiBase = `${origin}/api/v2/help_center`;
  const token = options.accessToken;

  const localePayload = await fetchZendeskJson<{
    locales?: string[];
    default_locale?: string;
  }>(`${apiBase}/locales.json`, token);

  const locales = (localePayload.locales ?? []).map((item) =>
    item.toLowerCase(),
  );
  const defaultLocale = (
    localePayload.default_locale ??
    locales[0] ??
    locale
  ).toLowerCase();
  const resolvedLocale = locales.includes(locale) ? locale : defaultLocale;

  const [categories, sections, articles] = await Promise.all([
    paginate<ZendeskCategory>(
      `${apiBase}/${resolvedLocale}/categories.json?per_page=100`,
      "categories",
      token,
    ),
    paginate<ZendeskSection>(
      `${apiBase}/${resolvedLocale}/sections.json?per_page=100`,
      "sections",
      token,
    ),
    paginate<ZendeskArticle>(
      `${apiBase}/${resolvedLocale}/articles.json?per_page=100`,
      "articles",
      token,
    ),
  ]);

  return {
    origin,
    locale: resolvedLocale,
    locales,
    defaultLocale,
    categories,
    sections,
    articles,
  };
}
