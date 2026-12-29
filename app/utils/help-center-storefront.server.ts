import type { AdminApiContext } from "@shopify/shopify-app-react-router/server";

export const HELP_CENTER_TEMPLATE_SUFFIX = "support-center";
export const HELP_CENTER_PAGE_HANDLE = "help-center";
export const HELP_CENTER_PAGE_TITLE = "Help Center";
export const HELP_CENTER_BLOCK_HANDLE = "help-center";
export const HELP_CENTER_APP_HANDLE = "lymow-support-center";
export const HELP_CENTER_EXTENSION_UUID = "01a28283-749b-7dea-8739-bf31c818579f";

export const STOREFRONT_SETUP_SCOPES = [
  "read_themes",
  "write_themes",
  "read_online_store_pages",
  "write_online_store_pages",
] as const;

export const APP_ACCESS_SCOPES = [
  "write_metaobjects",
  "write_metaobject_definitions",
  "read_metaobjects",
  "read_products",
  "write_files",
  "read_locales",
  "read_translations",
  "write_translations",
  "write_app_proxy",
  ...STOREFRONT_SETUP_SCOPES,
] as const;

const TEMPLATE_FILENAME = `templates/page.${HELP_CENTER_TEMPLATE_SUFFIX}.json`;
const APPS_SECTION_FILENAME = "sections/apps.liquid";
const APPS_SECTION_CUSTOM_CSS = [
  ".bg-custom {padding: 0;}",
  ".page-width {max-width: none;padding: 0;}",
  ".section {padding: 0;}"
];
const BLOCK_TYPE_PATTERN =
  /shopify:\/\/apps\/[^"'/\s]+\/blocks\/help-center\/[0-9a-fA-F-]{36}/;

export type HelpCenterStorefrontStatus =
  | "ready"
  | "needs_scopes"
  | "error";

export interface HelpCenterStorefrontResult {
  status: HelpCenterStorefrontStatus;
  pageHandle: string | null;
  pageUrl: string | null;
  templateSuffix: string;
  missingScopes: string[];
  error: string | null;
}

interface GraphqlErrorPayload {
  errors?: { message?: string }[];
}

interface ThemeFileNode {
  filename?: string;
  body?: { content?: string | null } | null;
}

interface ThemeFilesQuery {
  theme?: {
    files?: {
      pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
      nodes?: ThemeFileNode[] | null;
    } | null;
  } | null;
}

interface PagesQuery {
  pages?: {
    pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
    nodes?: PageNode[] | null;
  } | null;
}

interface PageNode {
  id?: string;
  handle?: string;
  templateSuffix?: string | null;
  isPublished?: boolean;
}

interface ThemeJson {
  sections?: Record<string, ThemeSection>;
  order?: string[];
}

interface ThemeSection {
  type?: string;
  disabled?: boolean;
  blocks?: Record<string, { type?: string; settings?: Record<string, unknown> }>;
  block_order?: string[];
  custom_css?: string[];
  settings?: Record<string, unknown>;
}

function graphqlError(payload: unknown): string | null {
  if (!payload || typeof payload !== "object" || !("errors" in payload)) {
    return null;
  }
  const errors = (payload as GraphqlErrorPayload).errors;
  return errors?.[0]?.message ?? null;
}

async function adminGraphql<T>(
  admin: AdminApiContext,
  query: string,
  variables?: Record<string, unknown>,
): Promise<T> {
  const response = await admin.graphql(
    query,
    variables ? { variables } : undefined,
  );
  const json = (await response.json()) as GraphqlErrorPayload & { data?: T };
  const error = graphqlError(json);
  if (error) {
    throw new Error(error);
  }
  if (!json.data) {
    throw new Error("shopify_graphql_failed");
  }
  return json.data;
}

function userErrorMessage(
  errors: { message?: string | null }[] | null | undefined,
): string | null {
  return errors?.find((error) => error.message)?.message ?? null;
}

export function resolveAppScopes(envScopes?: string): string[] {
  const fromEnv =
    envScopes
      ?.split(",")
      .map((scope) => scope.trim())
      .filter(Boolean) ?? [];
  return [...new Set([...APP_ACCESS_SCOPES, ...fromEnv])];
}

export function missingStorefrontScopes(granted: string[]): string[] {
  const grantedSet = new Set(granted);
  const missing: string[] = [];

  if (!grantedSet.has("write_themes") && !grantedSet.has("read_themes")) {
    missing.push("read_themes");
  }
  if (!grantedSet.has("write_themes")) {
    missing.push("write_themes");
  }
  if (
    !grantedSet.has("write_online_store_pages") &&
    !grantedSet.has("write_content") &&
    !grantedSet.has("read_online_store_pages") &&
    !grantedSet.has("read_content")
  ) {
    missing.push("read_online_store_pages");
  }
  if (
    !grantedSet.has("write_online_store_pages") &&
    !grantedSet.has("write_content")
  ) {
    missing.push("write_online_store_pages");
  }

  return missing;
}

function parseThemeJson(raw: string): ThemeJson | null {
  try {
    return JSON.parse(raw.replace(/\/\*[\s\S]*?\*\//g, "").trim()) as ThemeJson;
  } catch {
    return null;
  }
}

function templateHasHelpCenterBlock(raw: string, parsed: ThemeJson | null): boolean {
  if (BLOCK_TYPE_PATTERN.test(raw) || raw.includes("/blocks/help-center/")) {
    return true;
  }
  if (!parsed?.sections) return false;
  return JSON.stringify(parsed).includes("/blocks/help-center/");
}

function findHelpCenterBlockType(raw: string): string | null {
  return raw.match(BLOCK_TYPE_PATTERN)?.[0] ?? null;
}

function normalizeCss(value: string): string {
  return value.replace(/\s+/g, "").replace(/;}/g, "}");
}

function hasHelpCenterBlock(section: ThemeSection): boolean {
  return Object.values(section.blocks ?? {}).some((block) =>
    (block.type ?? "").includes("/blocks/help-center/"),
  );
}

function styleAppsSection(
  section: ThemeSection,
  supportsFullWidth: boolean,
): ThemeSection {
  const customCss = Array.isArray(section.custom_css) ? section.custom_css : [];
  const existingCss = normalizeCss(customCss.join(""));
  const missingCss = APPS_SECTION_CUSTOM_CSS.filter(
    (rule) => !existingCss.includes(normalizeCss(rule)),
  );
  const needsFullWidth = supportsFullWidth && section.settings?.full_width !== true;
  if (missingCss.length === 0 && !needsFullWidth) return section;

  return {
    ...section,
    custom_css: [...customCss, ...missingCss],
    settings: needsFullWidth
      ? { ...(section.settings ?? {}), full_width: true }
      : section.settings,
  };
}

function styleHelpCenterAppsSections(
  template: ThemeJson,
  supportsFullWidth: boolean,
): ThemeJson {
  let changed = false;
  const sections: Record<string, ThemeSection> = {};

  for (const [id, section] of Object.entries(template.sections ?? {})) {
    const next =
      section.type === "apps" && hasHelpCenterBlock(section)
        ? styleAppsSection(section, supportsFullWidth)
        : section;
    if (next !== section) changed = true;
    sections[id] = next;
  }

  return changed ? { ...template, sections } : template;
}

function buildHelpCenterTemplate(blockType: string): ThemeJson {
  return {
    sections: {
      main: {
        type: "main-page",
        disabled: true,
        settings: {
          content_width: "80ch",
        },
      },
      help_center_apps: {
        type: "apps",
        blocks: {
          help_center_block: {
            type: blockType,
            settings: {},
          },
        },
        block_order: ["help_center_block"],
        settings: {
          full_width: true,
          remove_vertical_spacing: true,
          remove_horizontal_spacing: true,
          background: "",
          background_gradient: "",
          text_color: "",
        },
      },
    },
    order: ["main", "help_center_apps"],
  };
}

function ensureHelpCenterBlock(
  template: ThemeJson,
  blockType: string,
): ThemeJson {
  const next: ThemeJson = {
    sections: { ...(template.sections ?? {}) },
    order: [...(template.order ?? [])],
  };

  if (Object.values(next.sections ?? {}).some(hasHelpCenterBlock)) {
    return template;
  }

  next.sections = next.sections ?? {};
  next.sections.help_center_apps = {
    type: "apps",
    blocks: {
      help_center_block: {
        type: blockType,
        settings: {},
      },
    },
    block_order: ["help_center_block"],
    settings: {
      full_width: true,
      remove_vertical_spacing: true,
      remove_horizontal_spacing: true,
      background: "",
      background_gradient: "",
      text_color: "",
    },
  };
  next.order = next.order ?? [];
  if (!next.order.includes("help_center_apps")) {
    next.order.push("help_center_apps");
  }
  return next;
}

async function loadGrantedScopes(admin: AdminApiContext): Promise<string[]> {
  const data = await adminGraphql<{
    currentAppInstallation?: {
      accessScopes?: { handle?: string | null }[] | null;
    } | null;
  }>(
    admin,
    `#graphql
      query HelpCenterGrantedScopes {
        currentAppInstallation {
          accessScopes {
            handle
          }
        }
      }`,
  );

  return (data.currentAppInstallation?.accessScopes ?? [])
    .map((scope) => scope.handle ?? "")
    .filter(Boolean);
}

async function loadAppHandle(admin: AdminApiContext): Promise<string> {
  const data = await adminGraphql<{
    app?: { handle?: string | null } | null;
  }>(
    admin,
    `#graphql
      query HelpCenterAppHandle {
        app {
          handle
        }
      }`,
  );
  return data.app?.handle || HELP_CENTER_APP_HANDLE;
}

async function loadShopUrl(admin: AdminApiContext): Promise<string> {
  const data = await adminGraphql<{
    shop?: {
      url?: string | null;
      primaryDomain?: { url?: string | null } | null;
    } | null;
  }>(
    admin,
    `#graphql
      query HelpCenterShopUrl {
        shop {
          url
          primaryDomain {
            url
          }
        }
      }`,
  );
  return (
    data.shop?.primaryDomain?.url ||
    data.shop?.url ||
    ""
  ).replace(/\/$/, "");
}

async function loadPublishedThemeId(admin: AdminApiContext): Promise<string> {
  const data = await adminGraphql<{
    themes?: { nodes?: { id?: string | null }[] | null } | null;
  }>(
    admin,
    `#graphql
      query HelpCenterPublishedTheme {
        themes(first: 1, roles: [MAIN]) {
          nodes {
            id
          }
        }
      }`,
  );
  const themeId = data.themes?.nodes?.[0]?.id;
  if (!themeId) {
    throw new Error("published_theme_missing");
  }
  return themeId;
}

async function loadThemeFiles(
  admin: AdminApiContext,
  themeId: string,
  filenames: string[],
): Promise<ThemeFileNode[]> {
  const files: ThemeFileNode[] = [];
  let cursor: string | null = null;

  for (let page = 0; page < 20; page += 1) {
    const data: ThemeFilesQuery = await adminGraphql<ThemeFilesQuery>(
      admin,
      `#graphql
        query HelpCenterThemeFiles(
          $themeId: ID!
          $filenames: [String!]
          $cursor: String
        ) {
          theme(id: $themeId) {
            files(filenames: $filenames, first: 50, after: $cursor) {
              pageInfo {
                hasNextPage
                endCursor
              }
              nodes {
                filename
                body {
                  ... on OnlineStoreThemeFileBodyText {
                    content
                  }
                }
              }
            }
          }
        }`,
      { themeId, filenames, cursor },
    );

    const connection = data.theme?.files ?? null;
    files.push(...(connection?.nodes ?? []));
    if (!connection?.pageInfo?.hasNextPage || !connection.pageInfo.endCursor) {
      break;
    }
    cursor = connection.pageInfo.endCursor;
  }

  return files;
}

async function discoverHelpCenterBlockType(
  admin: AdminApiContext,
  themeId: string,
  appHandle: string,
  currentTemplate = "",
): Promise<string> {
  const fromCurrent = findHelpCenterBlockType(currentTemplate);
  if (fromCurrent) return fromCurrent;

  const files = await loadThemeFiles(admin, themeId, ["templates/*.json"]);
  for (const file of files) {
    const content = file.body?.content ?? "";
    const found = findHelpCenterBlockType(content);
    if (found) return found;
  }
  return `shopify://apps/${appHandle}/blocks/${HELP_CENTER_BLOCK_HANDLE}/${HELP_CENTER_EXTENSION_UUID}`;
}

async function upsertThemeFile(
  admin: AdminApiContext,
  themeId: string,
  filename: string,
  value: string,
): Promise<void> {
  const data = await adminGraphql<{
    themeFilesUpsert?: {
      userErrors?: { message?: string | null }[] | null;
    } | null;
  }>(
    admin,
    `#graphql
      mutation HelpCenterThemeFilesUpsert(
        $themeId: ID!
        $files: [OnlineStoreThemeFilesUpsertFileInput!]!
      ) {
        themeFilesUpsert(files: $files, themeId: $themeId) {
          upsertedThemeFiles {
            filename
          }
          userErrors {
            field
            message
          }
        }
      }`,
    {
      themeId,
      files: [
        {
          filename,
          body: {
            type: "TEXT",
            value,
          },
        },
      ],
    },
  );

  const error = userErrorMessage(data.themeFilesUpsert?.userErrors);
  if (error) {
    throw new Error(error);
  }
}

async function ensureTemplate(
  admin: AdminApiContext,
  themeId: string,
  blockType: string,
): Promise<void> {
  const files = await loadThemeFiles(admin, themeId, [
    TEMPLATE_FILENAME,
    APPS_SECTION_FILENAME,
  ]);
  const current = files.find((file) => file.filename === TEMPLATE_FILENAME);
  const raw = current?.body?.content ?? "";
  const appsSection =
    files.find((file) => file.filename === APPS_SECTION_FILENAME)?.body
      ?.content ?? "";
  const supportsFullWidth = /"id"\s*:\s*"full_width"/.test(appsSection);

  if (!raw) {
    const template = styleHelpCenterAppsSections(
      buildHelpCenterTemplate(blockType),
      supportsFullWidth,
    );
    await upsertThemeFile(
      admin,
      themeId,
      TEMPLATE_FILENAME,
      `${JSON.stringify(template, null, 2)}\n`,
    );
    return;
  }

  const parsed = parseThemeJson(raw);
  const hasBlock = templateHasHelpCenterBlock(raw, parsed);
  if (!parsed) {
    if (hasBlock) return;
    throw new Error("help_center_template_unreadable");
  }

  const withBlock = hasBlock ? parsed : ensureHelpCenterBlock(parsed, blockType);
  const template = styleHelpCenterAppsSections(withBlock, supportsFullWidth);
  if (template === parsed) return;

  await upsertThemeFile(
    admin,
    themeId,
    TEMPLATE_FILENAME,
    `${JSON.stringify(template, null, 2)}\n`,
  );
}

async function loadPages(admin: AdminApiContext): Promise<PageNode[]> {
  const pages: PageNode[] = [];
  let cursor: string | null = null;

  for (let page = 0; page < 20; page += 1) {
    const data: PagesQuery = await adminGraphql<PagesQuery>(
      admin,
      `#graphql
        query HelpCenterPages($cursor: String) {
          pages(first: 50, after: $cursor) {
            pageInfo {
              hasNextPage
              endCursor
            }
            nodes {
              id
              handle
              templateSuffix
              isPublished
            }
          }
        }`,
      { cursor },
    );

    const connection: PagesQuery["pages"] = data.pages;
    pages.push(...(connection?.nodes ?? []));
    if (!connection?.pageInfo?.hasNextPage || !connection.pageInfo.endCursor) {
      break;
    }
    cursor = connection.pageInfo.endCursor;
  }

  return pages;
}

async function createHelpCenterPage(admin: AdminApiContext): Promise<PageNode> {
  const data = await adminGraphql<{
    pageCreate?: {
      page?: PageNode | null;
      userErrors?: { message?: string | null }[] | null;
    } | null;
  }>(
    admin,
    `#graphql
      mutation HelpCenterPageCreate($page: PageCreateInput!) {
        pageCreate(page: $page) {
          page {
            id
            handle
            templateSuffix
            isPublished
          }
          userErrors {
            field
            message
          }
        }
      }`,
    {
      page: {
        title: HELP_CENTER_PAGE_TITLE,
        handle: HELP_CENTER_PAGE_HANDLE,
        isPublished: true,
        templateSuffix: HELP_CENTER_TEMPLATE_SUFFIX,
      },
    },
  );

  const error = userErrorMessage(data.pageCreate?.userErrors);
  if (error) {
    throw new Error(error);
  }
  if (!data.pageCreate?.page?.handle) {
    throw new Error("help_center_page_create_failed");
  }
  return data.pageCreate.page;
}

async function updateHelpCenterPage(
  admin: AdminApiContext,
  page: PageNode,
): Promise<PageNode> {
  if (!page.id) {
    throw new Error("help_center_page_missing");
  }

  const needsSuffix = page.templateSuffix !== HELP_CENTER_TEMPLATE_SUFFIX;
  const needsPublish = page.isPublished === false;
  if (!needsSuffix && !needsPublish) {
    return page;
  }

  const data = await adminGraphql<{
    pageUpdate?: {
      page?: PageNode | null;
      userErrors?: { message?: string | null }[] | null;
    } | null;
  }>(
    admin,
    `#graphql
      mutation HelpCenterPageUpdate($id: ID!, $page: PageUpdateInput!) {
        pageUpdate(id: $id, page: $page) {
          page {
            id
            handle
            templateSuffix
            isPublished
          }
          userErrors {
            field
            message
          }
        }
      }`,
    {
      id: page.id,
      page: {
        ...(needsSuffix ? { templateSuffix: HELP_CENTER_TEMPLATE_SUFFIX } : {}),
        ...(needsPublish ? { isPublished: true } : {}),
      },
    },
  );

  const error = userErrorMessage(data.pageUpdate?.userErrors);
  if (error) {
    throw new Error(error);
  }
  return data.pageUpdate?.page ?? page;
}

async function ensurePage(admin: AdminApiContext): Promise<PageNode> {
  const pages = await loadPages(admin);
  const byHandle = pages.find((page) => page.handle === HELP_CENTER_PAGE_HANDLE);
  if (byHandle) {
    return updateHelpCenterPage(admin, byHandle);
  }

  const byTemplate = pages.find(
    (page) =>
      page.templateSuffix === HELP_CENTER_TEMPLATE_SUFFIX &&
      page.handle !== "support-app-download",
  );
  if (byTemplate) {
    return updateHelpCenterPage(admin, byTemplate);
  }

  return createHelpCenterPage(admin);
}

function pageUrl(shopUrl: string, handle: string): string | null {
  if (!shopUrl || !handle) return null;
  return `${shopUrl}/pages/${handle}`;
}

export async function inspectHelpCenterStorefront(
  admin: AdminApiContext,
): Promise<HelpCenterStorefrontResult> {
  try {
    const granted = await loadGrantedScopes(admin);
    const missingScopes = missingStorefrontScopes(granted);
    if (missingScopes.length > 0) {
      return {
        status: "needs_scopes",
        pageHandle: null,
        pageUrl: null,
        templateSuffix: HELP_CENTER_TEMPLATE_SUFFIX,
        missingScopes,
        error: null,
      };
    }

    const [pages, shopUrl] = await Promise.all([
      loadPages(admin),
      loadShopUrl(admin),
    ]);
    const page =
      pages.find(
        (item) =>
          item.handle === HELP_CENTER_PAGE_HANDLE &&
          item.templateSuffix === HELP_CENTER_TEMPLATE_SUFFIX,
      ) ??
      pages.find((item) => item.templateSuffix === HELP_CENTER_TEMPLATE_SUFFIX) ??
      pages.find((item) => item.handle === "support-app-download");

    if (!page?.handle) {
      return {
        status: "error",
        pageHandle: null,
        pageUrl: null,
        templateSuffix: HELP_CENTER_TEMPLATE_SUFFIX,
        missingScopes: [],
        error: "help_center_page_missing",
      };
    }

    const readyUrl =
      page.handle === "support-app-download" &&
      page.templateSuffix !== HELP_CENTER_TEMPLATE_SUFFIX
        ? `${pageUrl(shopUrl, page.handle)}?view=${HELP_CENTER_TEMPLATE_SUFFIX}`
        : pageUrl(shopUrl, page.handle);

    return {
      status: "ready",
      pageHandle: page.handle,
      pageUrl: readyUrl,
      templateSuffix: HELP_CENTER_TEMPLATE_SUFFIX,
      missingScopes: [],
      error: null,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "storefront_inspect_failed";
    return {
      status: "error",
      pageHandle: null,
      pageUrl: null,
      templateSuffix: HELP_CENTER_TEMPLATE_SUFFIX,
      missingScopes: [],
      error: message,
    };
  }
}

export async function ensureHelpCenterStorefront(
  admin: AdminApiContext,
): Promise<HelpCenterStorefrontResult> {
  try {
    const granted = await loadGrantedScopes(admin);
    const missingScopes = missingStorefrontScopes(granted);
    if (missingScopes.length > 0) {
      return {
        status: "needs_scopes",
        pageHandle: null,
        pageUrl: null,
        templateSuffix: HELP_CENTER_TEMPLATE_SUFFIX,
        missingScopes,
        error: null,
      };
    }

    const [themeId, appHandle, shopUrl] = await Promise.all([
      loadPublishedThemeId(admin),
      loadAppHandle(admin),
      loadShopUrl(admin),
    ]);
    const currentTemplate =
      (
        await loadThemeFiles(admin, themeId, [TEMPLATE_FILENAME])
      ).find((file) => file.filename === TEMPLATE_FILENAME)?.body?.content ?? "";
    const blockType = await discoverHelpCenterBlockType(
      admin,
      themeId,
      appHandle,
      currentTemplate,
    );
    await ensureTemplate(admin, themeId, blockType);
    const page = await ensurePage(admin);
    const handle = page.handle || HELP_CENTER_PAGE_HANDLE;

    return {
      status: "ready",
      pageHandle: handle,
      pageUrl: pageUrl(shopUrl, handle),
      templateSuffix: HELP_CENTER_TEMPLATE_SUFFIX,
      missingScopes: [],
      error: null,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "storefront_setup_failed";
    const exemptionDenied = /exemption/i.test(message);
    const accessDenied =
      !exemptionDenied &&
      /access denied|required access|write_themes|write_online_store_pages/i.test(
        message,
      );
    return {
      status: accessDenied ? "needs_scopes" : "error",
      pageHandle: null,
      pageUrl: null,
      templateSuffix: HELP_CENTER_TEMPLATE_SUFFIX,
      missingScopes: accessDenied ? [...STOREFRONT_SETUP_SCOPES] : [],
      error: message,
    };
  }
}
