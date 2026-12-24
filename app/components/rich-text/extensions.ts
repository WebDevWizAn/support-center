import { mergeAttributes, Node } from "@tiptap/core";
import { Image } from "@tiptap/extension-image";
import { TableKit } from "@tiptap/extension-table";
import { Youtube } from "@tiptap/extension-youtube";
import { StarterKit } from "@tiptap/starter-kit";

function mediaCssSize(width: unknown): string {
  if (typeof width === "number" && Number.isFinite(width)) {
    return `${width}px`;
  }
  if (typeof width !== "string") return "";
  const trimmed = width.trim();
  if (!trimmed) return "";
  if (/^\d+(\.\d+)?$/.test(trimmed)) return `${trimmed}px`;
  return trimmed;
}

function parseMediaWidth(element: HTMLElement): string | null {
  const styleWidth = element.style?.width?.trim();
  if (styleWidth) return styleWidth;
  const attrWidth = element.getAttribute("width")?.trim();
  return attrWidth || null;
}

function mediaStyle(width: unknown): string {
  const size = mediaCssSize(width);
  return `${size ? `width: ${size};` : ""} max-width: 100%; height: auto; border-radius: 6px; display: block; margin: 12px 0;`;
}

const SizedImage = Image.extend({
  atom: true,
  addAttributes() {
    return {
      ...this.parent?.(),
      width: {
        default: null,
        parseHTML: (element) => parseMediaWidth(element),
      },
    };
  },
  renderHTML({ HTMLAttributes }) {
    const width = HTMLAttributes.width;
    return [
      "img",
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        style: mediaStyle(width),
      }),
    ];
  },
});

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    video: {
      setVideo: (options: { src: string; width?: string | null }) => ReturnType;
    };
  }
}

const Video = Node.create({
  name: "video",
  group: "block",
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes() {
    return {
      src: { default: null },
      width: {
        default: null,
        parseHTML: (element) => parseMediaWidth(element),
      },
    };
  },
  parseHTML() {
    return [{ tag: "video[src]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return [
      "video",
      mergeAttributes(HTMLAttributes, {
        controls: "true",
        style: mediaStyle(HTMLAttributes.width),
      }),
    ];
  },
  addNodeView() {
    return ({ node }) => {
      const dom = document.createElement("div");
      dom.className = "rich-text-editor__video-cover";
      dom.style.cssText = mediaStyle(node.attrs.width);
      const video = document.createElement("video");
      video.src = node.attrs.src || "";
      video.muted = true;
      video.playsInline = true;
      video.preload = "metadata";
      video.tabIndex = -1;
      const play = document.createElement("span");
      play.className = "rich-text-editor__video-play";
      play.setAttribute("aria-hidden", "true");
      dom.append(video, play);
      return { dom };
    };
  },
  addCommands() {
    return {
      setVideo:
        (options) =>
        ({ commands }) =>
          commands.insertContent({ type: this.name, attrs: options }),
    };
  },
});

function youtubeCoverUrl(src: string): string {
  const match = String(src).match(
    /(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/,
  );
  return match ? `https://i.ytimg.com/vi/${match[1]}/hqdefault.jpg` : "";
}

const HtmlFigure = Node.create({
  name: "htmlFigure",
  group: "block",
  content: "table",
  defining: true,
  addAttributes() {
    return {
      class: {
        default: null,
        parseHTML: (element) => element.getAttribute("class"),
      },
      style: {
        default: null,
        parseHTML: (element) => element.getAttribute("style"),
      },
    };
  },
  parseHTML() {
    return [{ tag: "figure" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["figure", mergeAttributes(HTMLAttributes), 0];
  },
});

const YoutubeEmbed = Youtube.extend({
  atom: true,
  parseHTML() {
    return [
      ...(this.parent?.() ?? []),
      {
        tag: "iframe[src]",
        getAttrs: (element) => {
          if (!(element instanceof HTMLElement)) return false;
          const src = element.getAttribute("src") ?? "";
          if (!/youtube\.com|youtube-nocookie\.com|youtu\.be/.test(src)) return false;
          const width = parseMediaWidth(element);
          return width ? { src, width } : { src };
        },
      },
    ];
  },
  addNodeView() {
    return ({ node }) => {
      const dom = document.createElement("div");
      dom.className = "rich-text-editor__video-cover";
      dom.style.cssText = mediaStyle(node.attrs.width);
      const cover = youtubeCoverUrl(node.attrs.src || "");
      if (cover) {
        const image = document.createElement("img");
        image.src = cover;
        image.alt = "";
        dom.append(image);
      }
      const play = document.createElement("span");
      play.className = "rich-text-editor__video-play";
      play.setAttribute("aria-hidden", "true");
      dom.append(play);
      return { dom };
    };
  },
});

export function createRichTextExtensions() {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3, 4, 5, 6] },
      blockquote: false,
      code: false,
      codeBlock: false,
      horizontalRule: false,
      strike: false,
      link: {
        openOnClick: false,
        autolink: true,
        defaultProtocol: "https",
        HTMLAttributes: {
          rel: "noopener noreferrer",
          target: "_blank",
        },
      },
    }),
    SizedImage.configure({ allowBase64: true }),
    Video,
    HtmlFigure,
    TableKit.configure({
      table: { resizable: false },
    }),
    YoutubeEmbed.configure({
      controls: true,
      nocookie: true,
      width: "100%",
      height: 360,
    }),
  ];
}
