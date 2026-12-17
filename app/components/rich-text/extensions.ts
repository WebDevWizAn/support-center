import { mergeAttributes, Node } from "@tiptap/core";
import { Image } from "@tiptap/extension-image";
import { Youtube } from "@tiptap/extension-youtube";
import { StarterKit } from "@tiptap/starter-kit";

function mediaStyle(width: unknown): string {
  const size =
    typeof width === "number"
      ? `${width}px`
      : typeof width === "string" && width
        ? width
        : "";
  return `${size ? `width: ${size};` : ""} max-width: 100%; height: auto; border-radius: 6px; display: block; margin: 12px 0;`;
}

const SizedImage = Image.extend({
  atom: true,
  addAttributes() {
    return {
      ...this.parent?.(),
      width: {
        default: null,
        parseHTML: (element) => element.getAttribute("width") || element.style.width || null,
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
        parseHTML: (element) => element.getAttribute("width") || element.style.width || null,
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
  addCommands() {
    return {
      setVideo:
        (options) =>
        ({ commands }) =>
          commands.insertContent({ type: this.name, attrs: options }),
    };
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
          const width = element.getAttribute("width") || element.style.width || null;
          return width ? { src, width } : { src };
        },
      },
    ];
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
    YoutubeEmbed.configure({
      controls: true,
      nocookie: true,
      width: "100%",
      height: 360,
    }),
  ];
}
