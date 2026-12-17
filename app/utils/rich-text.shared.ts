interface RichTextNode {
  type?: string;
  value?: string;
  level?: number;
  listType?: string;
  url?: string;
  bold?: boolean;
  italic?: boolean;
  children?: RichTextNode[];
}

interface HtmlElement {
  tag: string;
  attrs: Record<string, string>;
  children: Array<HtmlElement | string>;
}

function isRichTextDocument(value: unknown): value is RichTextNode {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    (value as RichTextNode).type === "root" &&
    Array.isArray((value as RichTextNode).children)
  );
}

export function isRichTextJson(value: string): boolean {
  try {
    return isRichTextDocument(JSON.parse(value));
  } catch {
    return false;
  }
}

function extractPlainText(node: RichTextNode): string {
  if (node.type === "text") {
    return node.value ?? "";
  }

  if (!node.children?.length) {
    return "";
  }

  const parts = node.children.map(extractPlainText);

  if (node.type === "paragraph" || node.type === "heading") {
    return `${parts.join("")}\n`;
  }

  return parts.join("");
}

export function richTextToPlainText(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    return "";
  }

  if (isRichTextJson(trimmed)) {
    const document = JSON.parse(trimmed) as RichTextNode;
    return extractPlainText(document).replace(/\n+$/g, "");
  }

  return value;
}

export function plainTextToRichText(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    return "";
  }

  const lines = trimmed.split(/\r?\n/);
  const children = lines.map((line) => ({
    type: "paragraph",
    children: [{ type: "text", value: line }],
  }));

  return JSON.stringify({
    type: "root",
    children,
  });
}

export function richTextToHtml(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (!isRichTextJson(trimmed)) {
    return trimmed.startsWith("<") ? trimmed : escapeHtml(trimmed).replace(/\n/g, "<br>");
  }

  const document = JSON.parse(trimmed) as RichTextNode;
  return blocksToHtml(document.children ?? []);
}

export function htmlToRichText(value: string): string {
  const trimmed = value.trim();
  if (!trimmed || isEmptyHtml(trimmed)) return "";
  if (isRichTextJson(trimmed)) return trimmed;
  if (!trimmed.includes("<")) return plainTextToRichText(trimmed);

  const children = toBlocks(parseHtmlFragment(trimmed));
  if (children.length === 0) return "";

  return JSON.stringify({ type: "root", children });
}

export function toRichTextFieldValue(value: string): string {
  const trimmed = value.trim();
  if (!trimmed || isEmptyHtml(trimmed)) return "";
  if (isRichTextJson(trimmed)) return trimmed;
  if (trimmed.includes("<")) return htmlToRichText(trimmed);

  return plainTextToRichText(trimmed);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function decodeHtml(value: string): string {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&amp;/gi, "&");
}

function isEmptyHtml(value: string): boolean {
  if (!value.includes("<")) return false;

  const text = value
    .replace(/<br\s*\/?>/gi, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .trim();

  return text.length === 0 && !/<img\b/i.test(value);
}

function parseAttrs(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const pattern = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|(\S+))/g;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(raw))) {
    attrs[match[1].toLowerCase()] = decodeHtml(match[2] ?? match[3] ?? match[4] ?? "");
  }

  return attrs;
}

function parseHtmlFragment(html: string): Array<HtmlElement | string> {
  const root: HtmlElement = { tag: "root", attrs: {}, children: [] };
  const stack = [root];
  const pattern = /<\/?([a-zA-Z0-9]+)([^>]*)>|([^<]+)/g;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(html))) {
    if (match[3] != null) {
      const text = decodeHtml(match[3]);
      if (text) stack[stack.length - 1].children.push(text);
      continue;
    }

    const tag = match[1].toLowerCase();
    const isClose = match[0].startsWith("</");
    const selfClosing =
      match[0].endsWith("/>") || tag === "br" || tag === "img" || tag === "hr";

    if (isClose) {
      while (stack.length > 1 && stack[stack.length - 1].tag !== tag) {
        stack.pop();
      }
      if (stack.length > 1) stack.pop();
      continue;
    }

    const element: HtmlElement = { tag, attrs: parseAttrs(match[2] ?? ""), children: [] };
    stack[stack.length - 1].children.push(element);
    if (!selfClosing) stack.push(element);
  }

  return root.children;
}

function hasText(nodes: RichTextNode[]): boolean {
  return nodes.some((node) => {
    if (node.type === "text") return Boolean(node.value?.trim());
    return hasText(node.children ?? []);
  });
}

function inlineToNodes(
  nodes: Array<HtmlElement | string>,
  marks: { bold?: boolean; italic?: boolean },
): RichTextNode[] {
  const result: RichTextNode[] = [];

  for (const node of nodes) {
    if (typeof node === "string") {
      if (!node) continue;
      const text: RichTextNode = { type: "text", value: node };
      if (marks.bold) text.bold = true;
      if (marks.italic) text.italic = true;
      result.push(text);
      continue;
    }

    if (node.tag === "br") {
      result.push({ type: "text", value: "\n" });
      continue;
    }

    if (node.tag === "strong" || node.tag === "b") {
      result.push(...inlineToNodes(node.children, { ...marks, bold: true }));
      continue;
    }

    if (node.tag === "em" || node.tag === "i") {
      result.push(...inlineToNodes(node.children, { ...marks, italic: true }));
      continue;
    }

    if (node.tag === "a") {
      const children = inlineToNodes(node.children, marks).filter(
        (child) => child.type === "text",
      );
      if (node.attrs.href && hasText(children)) {
        result.push({ type: "link", url: node.attrs.href, children });
      } else {
        result.push(...children);
      }
      continue;
    }

    if (node.tag === "img" && node.attrs.src) {
      result.push({
        type: "link",
        url: node.attrs.src,
        children: [{ type: "text", value: node.attrs.alt || node.attrs.src }],
      });
      continue;
    }

    result.push(...inlineToNodes(node.children, marks));
  }

  return result;
}

function toBlocks(nodes: Array<HtmlElement | string>): RichTextNode[] {
  const blocks: RichTextNode[] = [];
  let loose: Array<HtmlElement | string> = [];

  const flush = () => {
    if (loose.length === 0) return;
    const children = inlineToNodes(loose, {});
    if (hasText(children)) {
      blocks.push({ type: "paragraph", children });
    }
    loose = [];
  };

  for (const node of nodes) {
    if (typeof node === "string") {
      if (node.trim()) loose.push(node);
      continue;
    }

    if (node.tag === "p" || node.tag === "div") {
      flush();
      const nested = toBlocks(node.children);
      if (nested.length > 0) {
        blocks.push(...nested);
      } else {
        const children = inlineToNodes(node.children, {});
        if (hasText(children)) blocks.push({ type: "paragraph", children });
      }
      continue;
    }

    if (/^h[1-6]$/.test(node.tag)) {
      flush();
      const children = inlineToNodes(node.children, {});
      if (hasText(children)) {
        blocks.push({
          type: "heading",
          level: Number(node.tag.slice(1)),
          children,
        });
      }
      continue;
    }

    if (node.tag === "ul" || node.tag === "ol") {
      flush();
      const items = node.children
        .filter((child): child is HtmlElement => typeof child !== "string" && child.tag === "li")
        .map((item) => ({
          type: "list-item",
          children: inlineToNodes(item.children, {}),
        }))
        .filter((item) => hasText(item.children));

      if (items.length > 0) {
        blocks.push({
          type: "list",
          listType: node.tag === "ol" ? "ordered" : "unordered",
          children: items,
        });
      }
      continue;
    }

    loose.push(node);
  }

  flush();
  return blocks;
}

function inlineToHtml(nodes: RichTextNode[] = []): string {
  return nodes
    .map((node) => {
      if (node.type === "text") {
        let html = escapeHtml(node.value ?? "").replace(/\n/g, "<br>");
        if (node.italic) html = `<em>${html}</em>`;
        if (node.bold) html = `<strong>${html}</strong>`;
        return html;
      }

      if (node.type === "link") {
        return `<a href="${escapeHtml(node.url ?? "")}">${inlineToHtml(node.children)}</a>`;
      }

      return inlineToHtml(node.children);
    })
    .join("");
}

function blocksToHtml(nodes: RichTextNode[] = []): string {
  return nodes
    .map((node) => {
      if (node.type === "paragraph") {
        return `<p>${inlineToHtml(node.children) || "<br>"}</p>`;
      }

      if (node.type === "heading") {
        const level = node.level && node.level >= 1 && node.level <= 6 ? node.level : 2;
        return `<h${level}>${inlineToHtml(node.children)}</h${level}>`;
      }

      if (node.type === "list") {
        const tag = node.listType === "ordered" ? "ol" : "ul";
        const items = (node.children ?? [])
          .map((item) => `<li>${inlineToHtml(item.children)}</li>`)
          .join("");
        return `<${tag}>${items}</${tag}>`;
      }

      return inlineToHtml([node]);
    })
    .join("");
}
