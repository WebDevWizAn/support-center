import { useEditor, useEditorState, EditorContent, type Editor } from "@tiptap/react";
import { NodeSelection } from "@tiptap/pm/state";
import { isValidYoutubeUrl } from "@tiptap/extension-youtube";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../i18n/use-i18n";
import { createRichTextExtensions } from "./rich-text/extensions";
import {
  listShopifyMedia,
  readFileAsDataUrl,
  uploadFileToShopify,
  type MediaFile,
} from "./rich-text/shopify-media";
import "./RichTextEditor.css";

type FieldElement = HTMLElement & { value?: string; files?: readonly File[] };

interface WidthEdit {
  pos: number;
  type: "image" | "video" | "youtube";
  width: string;
}

const MEDIA_NODES = new Set(["image", "video", "youtube"]);

function YoutubeIcon() {
  return (
    <svg className="rich-text-editor__youtube" viewBox="0 0 16 16" aria-hidden="true">
      <path
        fill="currentColor"
        d="M13.5 3.2c-.3-.9-1-1.2-2.1-1.3C9.8 1.8 8 1.8 8 1.8s-1.8 0-3.4.1c-1.1.1-1.8.4-2.1 1.3C2.2 4.1 2 5.4 2 8s.2 3.9.5 4.8c.3.9 1 1.2 2.1 1.3 1.6.1 3.4.1 3.4.1s1.8 0 3.4-.1c1.1-.1 1.8-.4 2.1-1.3.3-.9.5-2.2.5-4.8s-.2-3.9-.5-4.8zM6.8 10.4V5.6L10.6 8 6.8 10.4z"
      />
    </svg>
  );
}

function EditorDialog({
  title,
  closeLabel,
  wide = false,
  onClose,
  children,
  footer,
}: {
  title: string;
  closeLabel: string;
  wide?: boolean;
  onClose: () => void;
  children: ReactNode;
  footer: ReactNode;
}) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [onClose]);

  return createPortal(
    <div className="rich-text-editor__modal">
      <button
        type="button"
        className="rich-text-editor__backdrop"
        aria-label={closeLabel}
        onClick={onClose}
      />
      <div
        className={
          wide
            ? "rich-text-editor__dialog rich-text-editor__dialog--wide"
            : "rich-text-editor__dialog"
        }
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="rich-text-editor__dialog-header">
          <s-heading>{title}</s-heading>
          <button
            type="button"
            className="rich-text-editor__dialog-close"
            aria-label={closeLabel}
            onClick={onClose}
          >
            ×
          </button>
        </div>
        <div className="rich-text-editor__dialog-body">{children}</div>
        <div className="rich-text-editor__dialog-footer">{footer}</div>
      </div>
    </div>,
    document.body,
  );
}

type EditorIcon =
  | "text-bold"
  | "text-italic"
  | "text-underline"
  | "text-title"
  | "text"
  | "list-bulleted"
  | "link"
  | "image"
  | "video"
  | "youtube"
  | "code";

function EditorTool({
  label,
  icon,
  pressed = false,
  disabled = false,
  onPress,
}: {
  label: string;
  icon: EditorIcon;
  pressed?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <button
      type="button"
      className={pressed ? "rich-text-editor__tool is-active" : "rich-text-editor__tool"}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={disabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onPress}
    >
      {icon === "youtube" ? <YoutubeIcon /> : <s-icon type={icon} size="small" />}
    </button>
  );
}

function readFieldValue(element: FieldElement | null): string {
  return element?.value ?? "";
}

function normalizeEditorHtml(html: string): string {
  const text = html
    .replace(/<br\s*\/?>/gi, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/\u200B/g, "")
    .trim();
  if (!text && !/<(img|video|iframe|table)\b/i.test(html)) return "";
  return html;
}

function cssSize(value: string): string {
  const trimmed = value.trim();
  if (/^\d+(\.\d+)?$/.test(trimmed)) return `${trimmed}px`;
  return trimmed;
}

function withProtocol(url: string): string {
  if (/^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith("/") || url.startsWith("#")) {
    return url;
  }
  return `https://${url}`;
}

function isImageUrl(value: string): boolean {
  return (
    /\.(jpeg|jpg|gif|png|webp|svg)(?:\?.*)?$/i.test(value) ||
    /^data:image\/[a-z]+;base64,/i.test(value)
  );
}

function isDirectVideoUrl(value: string): boolean {
  return (
    /\.(mp4|webm|ogg)(?:\?.*)?$/i.test(value) ||
    /vimeo\.com|v\.shopify\.com/i.test(value)
  );
}

function clipboardFile(event: ClipboardEvent): File | null {
  const items = event.clipboardData?.items;
  if (!items) return null;
  for (const item of items) {
    if (item.type.startsWith("image/") || item.type.startsWith("video/")) {
      return item.getAsFile();
    }
  }
  return null;
}

function replaceMediaSrc(editor: Editor, fromSrc: string, toSrc: string) {
  let transaction = editor.state.tr;
  let changed = false;
  editor.state.doc.descendants((node, pos) => {
    if (
      (node.type.name === "image" || node.type.name === "video") &&
      node.attrs.src === fromSrc
    ) {
      transaction = transaction.setNodeMarkup(pos, undefined, {
        ...node.attrs,
        src: toSrc,
      });
      changed = true;
    }
  });
  if (changed) editor.view.dispatch(transaction);
  return changed;
}

function removeMediaSrc(editor: Editor, src: string) {
  const ranges: { from: number; to: number }[] = [];
  editor.state.doc.descendants((node, pos) => {
    if (
      (node.type.name === "image" || node.type.name === "video") &&
      node.attrs.src === src
    ) {
      ranges.push({ from: pos, to: pos + node.nodeSize });
    }
  });
  if (ranges.length === 0) return;
  let transaction = editor.state.tr;
  for (const range of ranges.reverse()) {
    transaction = transaction.delete(range.from, range.to);
  }
  editor.view.dispatch(transaction);
}

function readMediaSelection(editor: Editor): WidthEdit | null {
  const selection = editor.state.selection;
  if (!(selection instanceof NodeSelection)) return null;
  const type = selection.node.type.name;
  if (!MEDIA_NODES.has(type)) return null;
  const width = selection.node.attrs.width;
  return {
    pos: selection.from,
    type: type as WidthEdit["type"],
    width: width == null || width === "" ? "100%" : String(width),
  };
}

export default function RichTextEditor({
  label,
  value,
  onChange,
  required,
  readOnly = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  readOnly?: boolean;
}) {
  const { t } = useI18n();
  const onChangeRef = useRef(onChange);
  const valueRef = useRef(value);
  const editorRef = useRef<Editor | null>(null);
  const uploadRef = useRef<(file: File) => Promise<void>>(async () => {});
  const [isHtmlMode, setIsHtmlMode] = useState(false);
  const [htmlDraft, setHtmlDraft] = useState(value);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [widthEdit, setWidthEdit] = useState<WidthEdit | null>(null);
  const [widthValue, setWidthValue] = useState("100%");
  const [uploading, setUploading] = useState(0);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerType, setPickerType] = useState<"image" | "video">("image");
  const [pickerFiles, setPickerFiles] = useState<MediaFile[]>([]);
  const [pickerLoading, setPickerLoading] = useState(false);
  const [pickerSearch, setPickerSearch] = useState("");
  const [pickerHasNext, setPickerHasNext] = useState(false);
  const [pickerCursor, setPickerCursor] = useState<string | null>(null);
  const [pickerError, setPickerError] = useState("");
  const [mediaError, setMediaError] = useState("");
  const savedRange = useRef<{ from: number; to: number } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [youtubeOpen, setYoutubeOpen] = useState(false);
  const [youtubeUrl, setYoutubeUrl] = useState("");
  const [youtubeInvalid, setYoutubeInvalid] = useState(false);

  onChangeRef.current = onChange;
  valueRef.current = value;

  const editor = useEditor({
    extensions: createRichTextExtensions(),
    content: value || "",
    editable: !readOnly,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class: "rich-text-editor__content",
        "aria-label": label,
      },
      handlePaste: (_view, event) => {
        if (readOnly) return false;
        const file = clipboardFile(event);
        if (file) {
          event.preventDefault();
          savedRange.current = null;
          void uploadRef.current(file);
          return true;
        }

        const text = event.clipboardData?.getData("text")?.trim() ?? "";
        const current = editorRef.current;
        if (!current || !text) return false;

        if (isImageUrl(text)) {
          event.preventDefault();
          current.chain().focus().setImage({ src: text, alt: text }).run();
          return true;
        }
        if (isValidYoutubeUrl(text)) {
          event.preventDefault();
          current.chain().focus().setYoutubeVideo({ src: text, width: "100%" }).run();
          return true;
        }
        if (isDirectVideoUrl(text)) {
          event.preventDefault();
          current.chain().focus().setVideo({ src: text }).run();
          return true;
        }
        return false;
      },
      handleDrop: (_view, event, _slice, moved) => {
        if (readOnly || moved) return false;
        const file = event.dataTransfer?.files?.[0];
        if (!file) return false;
        if (!file.type.startsWith("image/") && !file.type.startsWith("video/")) return false;
        event.preventDefault();
        savedRange.current = null;
        void uploadRef.current(file);
        return true;
      },
    },
    onUpdate: ({ editor: current }) => {
      if (readOnly) return;
      const normalized = normalizeEditorHtml(current.getHTML());
      if (normalized === normalizeEditorHtml(valueRef.current)) return;
      onChangeRef.current(normalized);
    },
  });

  editorRef.current = editor;

  const toolbar = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      bold: current?.isActive("bold") ?? false,
      italic: current?.isActive("italic") ?? false,
      underline: current?.isActive("underline") ?? false,
      heading: current?.isActive("heading", { level: 3 }) ?? false,
      paragraph: current?.isActive("paragraph") ?? false,
      list: current?.isActive("bulletList") ?? false,
      link: current?.isActive("link") ?? false,
    }),
  });

  useEffect(() => {
    if (!editor) return;
    editor.setEditable(!readOnly);
  }, [editor, readOnly]);

  useEffect(() => {
    if (!editor) return;
    if (uploading > 0 || pickerOpen) return;
    if (normalizeEditorHtml(value) === normalizeEditorHtml(editor.getHTML())) return;
    editor.commands.setContent(value || "", { emitUpdate: false });
    setHtmlDraft(value);
  }, [editor, pickerOpen, uploading, value]);

  useEffect(() => {
    if (!editor) return;
    const syncWidth = () => {
      const next = readMediaSelection(editor);
      if (!next) return;
      setWidthEdit((current) =>
        current?.pos === next.pos && current.type === next.type ? current : next,
      );
    };
    editor.on("selectionUpdate", syncWidth);
    return () => {
      editor.off("selectionUpdate", syncWidth);
    };
  }, [editor]);

  useEffect(() => {
    if (widthEdit) setWidthValue(widthEdit.width);
  }, [widthEdit]);

  const publishHtml = (html: string) => {
    if (readOnly) return;
    const normalized = normalizeEditorHtml(html);
    if (normalized !== normalizeEditorHtml(valueRef.current)) {
      onChangeRef.current(normalized);
    }
  };

  const restoreSelection = (current: Editor) => {
    const range = savedRange.current;
    if (!range) {
      current.chain().focus().run();
      return current.chain().focus();
    }
    return current.chain().focus().setTextSelection(range);
  };

  const insertUploadedMedia = (current: Editor, file: File, src: string) => {
    const chain = restoreSelection(current);
    if (file.type.startsWith("image/")) {
      chain.setImage({ src, alt: file.name }).run();
    } else {
      chain.setVideo({ src }).run();
    }
    publishHtml(current.getHTML());
    savedRange.current = null;
  };

  uploadRef.current = async (file: File) => {
    const current = editorRef.current;
    if (!current) return;
    const tempUrl = URL.createObjectURL(file);
    setMediaError("");
    insertUploadedMedia(current, file, tempUrl);
    setUploading((count) => count + 1);
    let replaced = false;
    try {
      const cdnUrl = await uploadFileToShopify(file);
      replaced = replaceMediaSrc(current, tempUrl, cdnUrl);
      publishHtml(current.getHTML());
    } catch (error) {
      try {
        const dataUrl = await readFileAsDataUrl(file);
        replaced = replaceMediaSrc(current, tempUrl, dataUrl);
        publishHtml(current.getHTML());
      } catch {
        removeMediaSrc(current, tempUrl);
        publishHtml(current.getHTML());
        const message =
          error instanceof Error ? error.message : t("contentManager.editorUploadFailed");
        setMediaError(message);
      }
    } finally {
      if (replaced) URL.revokeObjectURL(tempUrl);
      setUploading((count) => Math.max(0, count - 1));
    }
  };

  const run = (command: (current: Editor) => void) => {
    if (!editor || readOnly) return;
    command(editor);
  };

  const openLink = () => {
    if (!editor || readOnly) return;
    setLinkUrl(String(editor.getAttributes("link").href ?? ""));
    setLinkOpen(true);
  };

  const applyLink = () => {
    if (!editor) return;
    const url = linkUrl.trim();
    if (!url) {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
    } else if (editor.isActive("link") || !editor.state.selection.empty) {
      editor
        .chain()
        .focus()
        .extendMarkRange("link")
        .setLink({
          href: withProtocol(url),
          target: "_blank",
          rel: "noopener noreferrer",
        })
        .run();
    } else {
      const href = withProtocol(url);
      editor
        .chain()
        .focus()
        .insertContent({
          type: "text",
          text: url,
          marks: [
            {
              type: "link",
              attrs: { href, target: "_blank", rel: "noopener noreferrer" },
            },
          ],
        })
        .run();
    }
    setLinkOpen(false);
  };

  const loadPickerFiles = async (
    type: "image" | "video",
    search: string,
    cursor: string | null,
    append: boolean,
  ) => {
    setPickerLoading(true);
    setPickerError("");
    try {
      const page = await listShopifyMedia(type, search, cursor);
      setPickerFiles((current) => (append ? [...current, ...page.files] : page.files));
      setPickerHasNext(page.hasNextPage);
      setPickerCursor(page.endCursor);
    } catch (error) {
      if (!append) setPickerFiles([]);
      setPickerHasNext(false);
      setPickerError(
        error instanceof Error ? error.message : t("contentManager.editorLibraryFailed"),
      );
    } finally {
      setPickerLoading(false);
    }
  };

  const rememberSelection = () => {
    const current = editorRef.current;
    if (!current) return;
    const { from, to } = current.state.selection;
    savedRange.current = { from, to };
  };

  const openPicker = (type: "image" | "video") => {
    if (readOnly) return;
    rememberSelection();
    setPickerType(type);
    setPickerSearch("");
    setPickerFiles([]);
    setPickerCursor(null);
    setPickerError("");
    setPickerOpen(true);
    void loadPickerFiles(type, "", null, false);
  };

  const selectPickerFile = (file: MediaFile) => {
    const current = editorRef.current;
    if (!current || !file.url) return;
    const chain = restoreSelection(current);
    if (pickerType === "image") {
      chain.setImage({ src: file.url, alt: file.alt || file.id }).run();
    } else if (isValidYoutubeUrl(file.url)) {
      chain.setYoutubeVideo({ src: file.url, width: "100%" }).run();
    } else {
      chain.setVideo({ src: file.url }).run();
    }
    publishHtml(current.getHTML());
    savedRange.current = null;
    setPickerOpen(false);
  };

  const handlePickerUpload = (file: File | undefined) => {
    if (!file) return;
    setPickerOpen(false);
    void uploadRef.current(file);
  };

  const openYoutube = () => {
    if (readOnly) return;
    setYoutubeUrl("");
    setYoutubeInvalid(false);
    setYoutubeOpen(true);
  };

  const applyYoutube = () => {
    if (!editor) return;
    const url = withProtocol(youtubeUrl.trim());
    if (!isValidYoutubeUrl(url)) {
      setYoutubeInvalid(true);
      return;
    }
    editor.chain().focus().setYoutubeVideo({ src: url, width: "100%" }).run();
    setYoutubeOpen(false);
  };

  const showHtml = () => {
    if (!editor || readOnly) return;
    setHtmlDraft(editor.getHTML());
    setIsHtmlMode(true);
  };

  const showVisual = () => {
    if (!editor) return;
    editor.commands.setContent(htmlDraft || "", { emitUpdate: false });
    publishHtml(editor.getHTML());
    setHtmlDraft(editor.getHTML());
    setIsHtmlMode(false);
  };

  const applyWidth = () => {
    if (!editor || !widthEdit) return;
    const size = cssSize(widthValue);
    editor
      .chain()
      .setNodeSelection(widthEdit.pos)
      .updateAttributes(widthEdit.type, { width: size || null })
      .run();
    setWidthEdit(null);
  };

  const active = toolbar ?? {
    bold: false,
    italic: false,
    underline: false,
    heading: false,
    paragraph: false,
    list: false,
    link: false,
  };

  return (
    <s-stack gap="small">
      <s-stack direction="inline" gap="small" alignItems="center">
        <s-text type="strong">
          {label}
          {required ? " *" : ""}
        </s-text>
        {uploading > 0 ? (
          <s-text tone="neutral">{t("contentManager.editorUploading")}</s-text>
        ) : null}
        {mediaError ? <s-text tone="critical">{mediaError}</s-text> : null}
      </s-stack>

      <div className="rich-text-editor__frame">
        <div className="rich-text-editor__toolbar">
          <EditorTool
            label={t("contentManager.editorBold")}
            icon="text-bold"
            pressed={active.bold}
            disabled={readOnly || isHtmlMode}
            onPress={() => run((current) => current.chain().focus().toggleBold().run())}
          />
          <EditorTool
            label={t("contentManager.editorItalic")}
            icon="text-italic"
            pressed={active.italic}
            disabled={readOnly || isHtmlMode}
            onPress={() => run((current) => current.chain().focus().toggleItalic().run())}
          />
          <EditorTool
            label={t("contentManager.editorUnderline")}
            icon="text-underline"
            pressed={active.underline}
            disabled={readOnly || isHtmlMode}
            onPress={() => run((current) => current.chain().focus().toggleUnderline().run())}
          />
          <EditorTool
            label={t("contentManager.editorHeading")}
            icon="text-title"
            pressed={active.heading}
            disabled={readOnly || isHtmlMode}
            onPress={() =>
              run((current) => current.chain().focus().toggleHeading({ level: 3 }).run())
            }
          />
          <EditorTool
            label={t("contentManager.editorParagraph")}
            icon="text"
            disabled={readOnly || isHtmlMode}
            onPress={() => run((current) => current.chain().focus().setParagraph().run())}
          />
          <EditorTool
            label={t("contentManager.editorList")}
            icon="list-bulleted"
            pressed={active.list}
            disabled={readOnly || isHtmlMode}
            onPress={() => run((current) => current.chain().focus().toggleBulletList().run())}
          />
          <EditorTool
            label={t("contentManager.editorLink")}
            icon="link"
            pressed={active.link}
            disabled={readOnly || isHtmlMode}
            onPress={openLink}
          />
          <EditorTool
            label={t("contentManager.editorImage")}
            icon="image"
            disabled={readOnly || isHtmlMode}
            onPress={() => openPicker("image")}
          />
          <EditorTool
            label={t("contentManager.editorVideo")}
            icon="video"
            disabled={readOnly || isHtmlMode}
            onPress={() => openPicker("video")}
          />
          <EditorTool
            label={t("contentManager.editorYoutube")}
            icon="youtube"
            disabled={readOnly || isHtmlMode}
            onPress={openYoutube}
          />
          <span className="rich-text-editor__toolbar-gap" />
          <EditorTool
            label={isHtmlMode ? t("contentManager.editorVisual") : t("contentManager.editorHtml")}
            icon="code"
            pressed={isHtmlMode}
            disabled={readOnly}
            onPress={() => (isHtmlMode ? showVisual() : showHtml())}
          />
        </div>
        {linkOpen && !isHtmlMode ? (
          <s-grid gridTemplateColumns="minmax(0, 1fr) auto auto" gap="small" alignItems="end">
            <s-text-field
              label={t("contentManager.editorLink")}
              labelAccessibilityVisibility="exclusive"
              value={linkUrl}
              placeholder={t("contentManager.editorLinkPlaceholder")}
              onInput={(event) =>
                setLinkUrl(readFieldValue(event.currentTarget as FieldElement))
              }
            />
            <s-button variant="primary" type="button" onClick={applyLink}>
              {t("contentManager.editorApply")}
            </s-button>
            <s-button variant="secondary" type="button" onClick={() => setLinkOpen(false)}>
              {t("contentManager.cancel")}
            </s-button>
          </s-grid>
        ) : null}
        <div className="rich-text-editor__surface">
          {isHtmlMode ? (
            <s-text-area
              label={label}
              labelAccessibilityVisibility="exclusive"
              value={htmlDraft}
              rows={12}
              required={required}
              readOnly={readOnly}
              placeholder={t("contentManager.editorHtmlPlaceholder")}
              onInput={(event) => {
                const next = readFieldValue(event.currentTarget as FieldElement);
                setHtmlDraft(next);
                publishHtml(next);
              }}
            />
          ) : null}
          <div style={{ display: isHtmlMode ? "none" : "block" }}>
            <EditorContent editor={editor} />
          </div>
        </div>
      </div>

      {pickerOpen ? (
        <EditorDialog
          title={
            pickerType === "image"
              ? t("contentManager.editorPickImage")
              : t("contentManager.editorPickVideo")
          }
          closeLabel={t("contentManager.cancel")}
          wide
          onClose={() => setPickerOpen(false)}
          footer={
            <s-button variant="secondary" type="button" onClick={() => setPickerOpen(false)}>
              {t("contentManager.cancel")}
            </s-button>
          }
        >
          <s-stack gap="base">
            <label className="rich-text-editor__upload">
              <input
                ref={fileInputRef}
                type="file"
                accept={pickerType === "image" ? "image/*" : "video/*"}
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = "";
                  handlePickerUpload(file);
                }}
              />
              <span>{t("contentManager.editorUpload")}</span>
            </label>
            {pickerError ? <s-text tone="critical">{pickerError}</s-text> : null}
            <s-search-field
              label={t("contentManager.editorSearch")}
              labelAccessibilityVisibility="exclusive"
              placeholder={t("contentManager.editorSearch")}
              value={pickerSearch}
              onInput={(event) => {
                const next = readFieldValue(event.currentTarget as FieldElement);
                setPickerSearch(next);
                void loadPickerFiles(pickerType, next, null, false);
              }}
            />
            {pickerLoading && pickerFiles.length === 0 ? (
              <s-stack gap="small" alignItems="center">
                <s-spinner accessibilityLabel={t("contentManager.editorLoading")} />
                <s-text tone="neutral">{t("contentManager.editorLoading")}</s-text>
              </s-stack>
            ) : pickerFiles.length === 0 && !pickerError ? (
              <s-text tone="neutral">
                {pickerType === "image"
                  ? t("contentManager.editorEmptyImage")
                  : t("contentManager.editorEmptyVideo")}
              </s-text>
            ) : pickerFiles.length === 0 ? null : (
              <s-stack gap="base">
                <div className="rich-text-editor__media-grid">
                  {pickerFiles.map((item, index) => (
                    <button
                      key={item.id || index}
                      type="button"
                      className="rich-text-editor__media-item"
                      onClick={() => selectPickerFile(item)}
                      aria-label={item.alt || item.id || t("contentManager.editorImage")}
                    >
                      {item.previewUrl ? (
                        <img src={item.previewUrl} alt={item.alt || ""} />
                      ) : (
                        <span>{t("contentManager.editorVideo")}</span>
                      )}
                    </button>
                  ))}
                </div>
                {pickerHasNext ? (
                  <s-button
                    variant="secondary"
                    type="button"
                    loading={pickerLoading}
                    onClick={() =>
                      void loadPickerFiles(pickerType, pickerSearch, pickerCursor, true)
                    }
                  >
                    {t("contentManager.editorLoadMore")}
                  </s-button>
                ) : null}
              </s-stack>
            )}
          </s-stack>
        </EditorDialog>
      ) : null}

      {youtubeOpen ? (
        <EditorDialog
          title={t("contentManager.editorYoutubeTitle")}
          closeLabel={t("contentManager.cancel")}
          onClose={() => setYoutubeOpen(false)}
          footer={
            <>
              <s-button variant="secondary" type="button" onClick={() => setYoutubeOpen(false)}>
                {t("contentManager.cancel")}
              </s-button>
              <s-button variant="primary" type="button" onClick={applyYoutube}>
                {t("contentManager.editorApply")}
              </s-button>
            </>
          }
        >
          <s-stack gap="small">
            <s-text-field
              label={t("contentManager.editorYoutube")}
              labelAccessibilityVisibility="exclusive"
              value={youtubeUrl}
              placeholder={t("contentManager.editorYoutubePlaceholder")}
              onInput={(event) => {
                setYoutubeUrl(readFieldValue(event.currentTarget as FieldElement));
                setYoutubeInvalid(false);
              }}
            />
            {youtubeInvalid ? (
              <s-text tone="critical">{t("contentManager.editorYoutubeInvalid")}</s-text>
            ) : null}
          </s-stack>
        </EditorDialog>
      ) : null}

      {widthEdit && !isHtmlMode ? (
        <s-section heading={t("contentManager.editorWidth")}>
          <s-stack gap="base">
            <s-text-field
              label={t("contentManager.editorWidth")}
              labelAccessibilityVisibility="exclusive"
              value={widthValue}
              details={t("contentManager.editorWidthDetails")}
              onInput={(event) =>
                setWidthValue(readFieldValue(event.currentTarget as FieldElement))
              }
            />
            <s-button-group accessibilityLabel={t("contentManager.editorWidth")}>
              <s-button slot="primary-action" variant="primary" type="button" onClick={applyWidth}>
                {t("contentManager.editorApply")}
              </s-button>
              <s-button
                slot="secondary-actions"
                variant="secondary"
                type="button"
                onClick={() => setWidthEdit(null)}
              >
                {t("contentManager.cancel")}
              </s-button>
            </s-button-group>
          </s-stack>
        </s-section>
      ) : null}
    </s-stack>
  );
}
