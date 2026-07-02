interface RichTextNode {
  type?: string;
  value?: string;
  children?: RichTextNode[];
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

export function toRichTextFieldValue(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    return "";
  }

  if (isRichTextJson(trimmed)) {
    return trimmed;
  }

  return plainTextToRichText(trimmed);
}
