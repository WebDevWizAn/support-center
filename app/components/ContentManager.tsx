import { useEffect, useMemo, useState } from "react";
import { useFetcher, useNavigate } from "react-router";
import { Modal, TitleBar, useAppBridge } from "@shopify/app-bridge-react";
import type { ContentTypeConfig, ContentTypeKey, FieldConfig } from "../models/content-types";
import { CONTENT_TAB_KEYS, getLocalizedContentType } from "../models/content-types";
import type { MetaobjectEntry } from "../utils/metaobjects.server";
import type { StoreProduct } from "../utils/products.shared";
import {
  formatProductHandles,
  getProductTitles,
  getSelectedProductLabels,
  getSelectionIdsFromHandles,
  parseProductHandles,
} from "../utils/products.shared";
import { richTextToPlainText } from "../utils/rich-text.shared";
import { useI18n } from "../i18n/use-i18n";

interface ContentManagerProps {
  config: ContentTypeConfig;
  contentKey: ContentTypeKey;
  entries: MetaobjectEntry[];
  products: StoreProduct[];
  categories?: MetaobjectEntry[];
}

type FieldValues = Record<string, string>;

type FieldElement = HTMLElement & {
  value?: string;
  checked?: boolean;
};

function readFieldValue(element: FieldElement | null): string {
  return element?.value ?? "";
}

function emptyValues(config: ContentTypeConfig): FieldValues {
  const values: FieldValues = {};

  for (const field of config.fields) {
    values[field.key] = field.inputType === "boolean" ? "true" : "";
  }

  return values;
}

function valuesFromEntry(
  config: ContentTypeConfig,
  entry: MetaobjectEntry,
): FieldValues {
  const values = emptyValues(config);

  for (const field of config.fields) {
    const rawValue = entry.fields[field.key] ?? values[field.key];
    values[field.key] =
      field.inputType === "richtext"
        ? richTextToPlainText(rawValue)
        : rawValue;
  }

  return values;
}

function getListLabel(entry: MetaobjectEntry, config: ContentTypeConfig): string {
  return entry.fields[config.listField] || entry.handle;
}

function isPublished(entry: MetaobjectEntry): boolean {
  return entry.fields.published === "true";
}

function appendFieldValues(
  formData: FormData,
  config: ContentTypeConfig,
  values: FieldValues,
) {
  for (const field of config.fields) {
    if (field.inputType === "boolean") {
      formData.set(field.key, values[field.key] === "true" ? "on" : "off");
      continue;
    }

    formData.set(field.key, values[field.key] ?? "");
  }
}

type PickedProduct = {
  id: string;
  handle?: string;
  title?: string;
};

type AppBridgeWithResourcePicker = ReturnType<typeof useAppBridge> & {
  resourcePicker: (options: {
    type: "product";
    multiple: boolean;
    action: "select";
    selectionIds?: Array<{ id: string }>;
  }) => Promise<PickedProduct[] | undefined>;
};

/* ------------------------------------------------------------------ */
/*  表单字段组件                                                       */
/* ------------------------------------------------------------------ */

/** 获取已发布的分类名称列表 */
function getPublishedCategoryNames(categories: MetaobjectEntry[]): string[] {
  return categories
    .filter((cat) => cat.fields.published === "true")
    .map((cat) => cat.fields.name)
    .filter(Boolean);
}

/** 分类下拉选择组件 */
function CategorySelectField({
  field,
  value,
  categories,
  onChange,
}: {
  field: FieldConfig;
  value: string;
  categories: MetaobjectEntry[];
  onChange: (key: string, value: string) => void;
}) {
  const { t } = useI18n();
  const categoryNames = getPublishedCategoryNames(categories);

  return (
    <s-stack gap="small">
      <s-text type="strong">{field.label}</s-text>
      <select
        value={value}
        onChange={(event) => {
          onChange(field.key, event.target.value);
        }}
        style={{
          width: "100%",
          padding: "8px 12px",
          fontSize: "14px",
          lineHeight: "20px",
          border: "1px solid var(--s-color-border-base, #8a8a8a)",
          borderRadius: "8px",
          backgroundColor: "var(--s-color-bg-fill, #fff)",
          color: "var(--s-color-text-base, #1a1a1a)",
          appearance: "auto",
          cursor: "pointer",
        }}
      >
        <option value="">{t("common.selectCategory")}</option>
        {categoryNames.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </select>
      {categoryNames.length === 0 && (
        <s-text tone="neutral">{t("common.categoriesHint")}</s-text>
      )}
    </s-stack>
  );
}

import { useRef } from "react";

function RichTextEditor({
  label,
  value,
  onChange,
  required,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
}) {
  const editorRef = useRef<HTMLDivElement>(null);
  const [isHtmlMode, setIsHtmlMode] = useState(false);
  const [htmlValue, setHtmlValue] = useState(value);
  const localValueRef = useRef(value);

  // 选区保存 Ref
  const savedRangeRef = useRef<Range | null>(null);
  const savedOffsetsRef = useRef<{ start: number; end: number } | null>(null);

  // 深度遍历编辑器，获取当前选区在纯文本中的起始和结束字符偏移量
  const getSelectionOffsets = () => {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || !editorRef.current) {
      return null;
    }

    try {
      const range = selection.getRangeAt(0);
      if (!editorRef.current.contains(range.commonAncestorContainer)) {
        return null;
      }

      let startOffset = 0;
      let endOffset = 0;
      let foundStart = false;
      let foundEnd = false;

      const nodeIterator = document.createNodeIterator(
        editorRef.current,
        NodeFilter.SHOW_TEXT
      );

      let currentNode;
      while ((currentNode = nodeIterator.nextNode())) {
        const nodeLength = currentNode.textContent?.length ?? 0;

        // 寻找起点字符数偏移量
        if (!foundStart) {
          if (currentNode === range.startContainer) {
            startOffset += range.startOffset;
            foundStart = true;
          } else {
            startOffset += nodeLength;
          }
        }

        // 寻找终点字符数偏移量
        if (!foundEnd) {
          if (currentNode === range.endContainer) {
            endOffset += range.endOffset;
            foundEnd = true;
          } else {
            endOffset += nodeLength;
          }
        }

        if (foundStart && foundEnd) break;
      }

      return { start: startOffset, end: endOffset };
    } catch (e) {
      console.warn("[RichTextEditor] 计算选区偏移量失败 / Failed to calc range offsets:", e);
      return null;
    }
  };

  // 根据纯文本字符偏移量，在最新的 DOM 树中重新构建并应用 Range 选区
  const restoreSelectionByOffsets = (offsets: { start: number; end: number } | null) => {
    editorRef.current?.focus();
    const selection = window.getSelection();
    if (!selection || !editorRef.current) return;

    if (!offsets) {
      // 降级策略：折叠至编辑器末尾
      try {
        const range = document.createRange();
        range.selectNodeContents(editorRef.current);
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
      } catch (err) {
        console.error("[RichTextEditor] 降级至末尾生成选区失败:", err);
      }
      return;
    }

    const targetStart = offsets.start;
    const targetEnd = offsets.end;

    let currentStartNode: Node | null = null;
    let currentStartOffset = 0;
    let currentEndNode: Node | null = null;
    let currentEndOffset = 0;

    let charCount = 0;
    const nodeIterator = document.createNodeIterator(
      editorRef.current,
      NodeFilter.SHOW_TEXT
    );

    let currentNode;
    let lastTextNode: Node | null = null;

    while ((currentNode = nodeIterator.nextNode())) {
      lastTextNode = currentNode;
      const nodeLength = currentNode.textContent?.length ?? 0;

      // 定位起点字符所在文本节点
      if (currentStartNode === null && charCount + nodeLength >= targetStart) {
        currentStartNode = currentNode;
        currentStartOffset = targetStart - charCount;
      }

      // 定位终点字符所在文本节点
      if (currentEndNode === null && charCount + nodeLength >= targetEnd) {
        currentEndNode = currentNode;
        currentEndOffset = targetEnd - charCount;
      }

      charCount += nodeLength;
      if (currentStartNode !== null && currentEndNode !== null) break;
    }

    // 针对边界越界等异常的兜底，指向最后一个文本节点或根容器
    if (currentStartNode === null) {
      if (lastTextNode) {
        currentStartNode = lastTextNode;
        currentStartOffset = lastTextNode.textContent?.length ?? 0;
      } else {
        currentStartNode = editorRef.current;
        currentStartOffset = editorRef.current.childNodes.length;
      }
    }
    if (currentEndNode === null) {
      if (lastTextNode) {
        currentEndNode = lastTextNode;
        currentEndOffset = lastTextNode.textContent?.length ?? 0;
      } else {
        currentEndNode = editorRef.current;
        currentEndOffset = editorRef.current.childNodes.length;
      }
    }

    try {
      const range = document.createRange();
      range.setStart(currentStartNode, currentStartOffset);
      range.setEnd(currentEndNode, currentEndOffset);
      selection.removeAllRanges();
      selection.addRange(range);
      savedRangeRef.current = range; // 同步更新 Range
    } catch (e) {
      console.error("[RichTextEditor] 按偏移量 [start, end] 创建 Range 抛出异常:", e);
      try {
        const range = document.createRange();
        range.selectNodeContents(editorRef.current);
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
        savedRangeRef.current = range;
      } catch (err) {
        console.error("[RichTextEditor] 终极降级选区亦失败:", err);
      }
    }
  };

  // 保存当前的编辑器选区
  const saveSelection = (source = "unknown") => {
    const selection = window.getSelection();
    if (selection && selection.rangeCount > 0) {
      const range = selection.getRangeAt(0);
      // 必须确保选区在当前的富文本编辑器容器内
      if (editorRef.current?.contains(range.commonAncestorContainer)) {
        savedRangeRef.current = range.cloneRange();
        
        // 计算字符偏移量并保存
        const offsets = getSelectionOffsets();
        if (offsets) {
          savedOffsetsRef.current = offsets;
          console.log(`[RichTextEditor] 选区已保存 (来源: ${source}), collapsed: ${range.collapsed}, offsets: [${offsets.start}, ${offsets.end}], 内容: "${range.toString().slice(0, 30)}"`);
        }
      }
    }
  };

  // 恢复之前保存的编辑器选区，若无选区则默认定位到末尾
  const restoreSelection = () => {
    // 尝试聚焦编辑器
    editorRef.current?.focus();
    const selection = window.getSelection();
    if (!selection) {
      console.warn("[RichTextEditor] restoreSelection: 浏览器 window.getSelection() 返回空");
      return;
    }

    // 检查当前浏览器中是否已经存在编辑器内部的有效选区，如果是，则直接沿用
    let currentRange: Range | null = null;
    if (selection.rangeCount > 0) {
      try {
        const range = selection.getRangeAt(0);
        if (editorRef.current?.contains(range.commonAncestorContainer)) {
          currentRange = range;
        }
      } catch (err) {
        console.warn("读取当前选区状态失败 / Failed to read current range:", err);
      }
    }

    if (currentRange) {
      console.log(`[RichTextEditor] 沿用当前编辑器内的有效选区, collapsed: ${currentRange.collapsed}, 内容: "${currentRange.toString().slice(0, 30)}"`);
      return; // 沿用有效选区，不做任何干涉
    }

    // 否则，优先利用抗重绘的字符偏移量恢复选区
    if (savedOffsetsRef.current) {
      console.log(`[RichTextEditor] 准备根据字符偏移量恢复选区: [${savedOffsetsRef.current.start}, ${savedOffsetsRef.current.end}]`);
      restoreSelectionByOffsets(savedOffsetsRef.current);
    } else {
      console.log("[RichTextEditor] 无有效选区且无保存的偏移量，执行降级策略：光标置于编辑器最末尾");
      restoreSelectionByOffsets(null);
    }
  };

  // Shopify 媒体文件选择器状态
  const [showPicker, setShowPicker] = useState(false);
  const [pickerType, setPickerType] = useState<"image" | "video">("image");
  const [pickerFiles, setPickerFiles] = useState<any[]>([]);
  const [pickerLoading, setPickerLoading] = useState(false);
  const [pickerSearch, setPickerSearch] = useState("");
  const [pickerHasNext, setPickerHasNext] = useState(false);
  const [pickerCursor, setPickerCursor] = useState<string | null>(null);

  // 原生 Range 插入辅助，优先使用之前保存的选区，防焦点丢失导致插入到末尾
  const insertHtmlAtCursor = (html: string) => {
    restoreSelection();
    const selection = window.getSelection();
    if (!selection) return;

    let range = savedRangeRef.current;
    if (!range) {
      range = document.createRange();
      if (editorRef.current) {
        range.selectNodeContents(editorRef.current);
        range.collapse(false); // 强制光标到编辑区末尾
      }
    }

    // 创建 DOM 片段安全插入
    const el = document.createElement("div");
    el.innerHTML = html;
    const frag = document.createDocumentFragment();
    let node;
    while ((node = el.firstChild)) {
      frag.appendChild(node);
    }
    
    range.insertNode(frag);
    
    // 折叠光标到新插入元素的后方，保证连续输入
    range.collapse(false);
    selection.removeAllRanges();
    selection.addRange(range);

    // 插入后更新保存的选区
    savedRangeRef.current = range.cloneRange();
  };

  useEffect(() => {
    if (editorRef.current && !isHtmlMode) {
      // 只有当传入的 value 与我们上次同步记录的 localValue 不同时，才允许 DOM 重写回填（代表是外部数据切换）
      // 或者是当编辑器刚刚挂载且其 innerHTML 为空时，我们也必须回填内容，防止切换模式或初始化时内容丢失
      const shouldUpdateDOM = 
        localValueRef.current !== value || 
        editorRef.current.innerHTML === "" || 
        editorRef.current.innerHTML === "<p><br></p>";

      if (shouldUpdateDOM) {
        localValueRef.current = value;
        if (editorRef.current.innerHTML !== value) {
          editorRef.current.innerHTML = value || "<p><br></p>";
          // 外部重写数据后，原有选区失效，需要置空以防使用过期的 range 报错
          savedRangeRef.current = null;
          savedOffsetsRef.current = null;
        }
      }
    }
    setHtmlValue(value);
  }, [value, isHtmlMode]);

  const handleEditorInput = () => {
    if (editorRef.current) {
      const html = editorRef.current.innerHTML;
      localValueRef.current = html; // 标记此更新由编辑器内部变更引起
      onChange(html);
    }
  };

  const handleTextAreaChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    localValueRef.current = val; // 标记此更新由代码编辑器内部变更引起
    setHtmlValue(val);
    onChange(val);
  };

  // 手动操作 DOM 切换内联样式（加粗/斜体/下划线）
  const toggleInlineStyle = (tagName: string) => {
    restoreSelection();
    const selection = window.getSelection();
    if (!selection) return;

    const range = savedRangeRef.current;
    if (!range) return;

    const upperTag = tagName.toUpperCase();

    // 1. 如果当前没有选中文本（光标折叠状态）
    if (range.collapsed) {
      let parent = range.commonAncestorContainer as Node | null;
      let tagNode: HTMLElement | null = null;
      while (parent && parent !== editorRef.current) {
        if (parent instanceof HTMLElement && parent.nodeName === upperTag) {
          tagNode = parent;
          break;
        }
        parent = parent.parentNode;
      }

      if (tagNode) {
        // 如果已经身处该样式标签内，则在标签后插入一个零宽空白字符，并移出焦点以实现“退出样式”
        const textNode = document.createTextNode("\u200B");
        tagNode.parentNode?.insertBefore(textNode, tagNode.nextSibling);
        
        const newRange = document.createRange();
        newRange.setStart(textNode, 1);
        newRange.collapse(true);
        selection.removeAllRanges();
        selection.addRange(newRange);
        savedRangeRef.current = newRange;
      } else {
        // 如果未身处该样式标签，则创建一个样式元素并插入一个零宽空白字符，将光标定位于其内部
        const styleEl = document.createElement(tagName);
        styleEl.appendChild(document.createTextNode("\u200B"));
        range.insertNode(styleEl);
        
        const newRange = document.createRange();
        newRange.setStart(styleEl.firstChild!, 1);
        newRange.collapse(true);
        selection.removeAllRanges();
        selection.addRange(newRange);
        savedRangeRef.current = newRange;
      }
    } else {
      // 2. 如果当前有选中文本
      let parent = range.commonAncestorContainer as Node | null;
      if (parent && parent.nodeType === Node.TEXT_NODE) {
        parent = parent.parentNode;
      }
      
      let isStyled = false;
      let current = parent;
      while (current && current !== editorRef.current) {
        if (current instanceof HTMLElement && current.nodeName === upperTag) {
          isStyled = true;
          break;
        }
        current = current.parentNode;
      }

      if (isStyled && current && current instanceof HTMLElement) {
        // 解除样式包裹：将样式标签内的所有子节点提到外层，并移除样式标签
        const parentNode = current.parentNode;
        if (parentNode) {
          while (current.firstChild) {
            parentNode.insertBefore(current.firstChild, current);
          }
          parentNode.removeChild(current);
        }
      } else {
        // 包裹样式标签
        const styleEl = document.createElement(tagName);
        try {
          const fragment = range.extractContents();
          styleEl.appendChild(fragment);
          range.insertNode(styleEl);
          
          // 重新选中刚刚包裹的内容，确保连续操作
          const newRange = document.createRange();
          newRange.selectNodeContents(styleEl);
          selection.removeAllRanges();
          selection.addRange(newRange);
          savedRangeRef.current = newRange;
        } catch (e) {
          console.error("[RichTextEditor] 手动包裹行内样式失败:", e);
        }
      }
    }

    saveSelection("toggleInlineStyle");
    handleEditorInput();
  };

  // 手动操作 DOM 切换块级样式（段落 H3 / P）
  const toggleBlockStyle = (tagName: string) => {
    restoreSelection();
    const selection = window.getSelection();
    if (!selection) return;

    const range = savedRangeRef.current;
    if (!range) return;

    // 寻找最接近的块级父节点（作为编辑器的直接子节点）
    let blockNode = range.commonAncestorContainer as Node | null;
    if (blockNode === editorRef.current) {
      if (range.startContainer.childNodes[range.startOffset]) {
        blockNode = range.startContainer.childNodes[range.startOffset];
      } else {
        blockNode = range.startContainer;
      }
    }

    while (blockNode && blockNode.parentNode !== editorRef.current && blockNode !== editorRef.current) {
      blockNode = blockNode.parentNode;
    }

    if (blockNode && blockNode instanceof HTMLElement && blockNode !== editorRef.current) {
      const newBlock = document.createElement(tagName);
      newBlock.style.cssText = blockNode.style.cssText; // 保留原块级样式
      
      while (blockNode.firstChild) {
        newBlock.appendChild(blockNode.firstChild);
      }
      
      blockNode.parentNode?.replaceChild(newBlock, blockNode);
      
      const newRange = document.createRange();
      newRange.selectNodeContents(newBlock);
      newRange.collapse(false); // 定位到块末尾
      selection.removeAllRanges();
      selection.addRange(newRange);
      savedRangeRef.current = newRange;
    } else {
      // 若编辑器是空的，直接创建块元素插入
      const newBlock = document.createElement(tagName);
      newBlock.appendChild(document.createTextNode("\u200B"));
      editorRef.current?.appendChild(newBlock);
      
      const newRange = document.createRange();
      newRange.setStart(newBlock.firstChild!, 1);
      newRange.collapse(true);
      selection.removeAllRanges();
      selection.addRange(newRange);
      savedRangeRef.current = newRange;
    }

    saveSelection("toggleBlockStyle");
    handleEditorInput();
  };

  const execCmd = (command: string, value: string = "") => {
    try {
      console.log(`[RichTextEditor] 准备执行命令: ${command}, 参数: ${value}`);
      if (command === "bold") {
        toggleInlineStyle("strong");
      } else if (command === "italic") {
        toggleInlineStyle("em");
      } else if (command === "underline") {
        toggleInlineStyle("u");
      } else if (command === "formatBlock") {
        const tag = value.replace(/[<>]/g, "");
        toggleBlockStyle(tag);
      } else {
        restoreSelection();
        const result = document.execCommand(command, false, value);
        console.log(`[RichTextEditor] 兜底原生命令 [${command}] 执行结果: ${result}`);
        saveSelection("execCmd_fallback");
        handleEditorInput();
      }
    } catch (err) {
      console.error(`[RichTextEditor] 执行编辑器命令 [${command}] 抛出异常:`, err);
    }
  };
  // 异步加载与检索 Shopify 媒体库文件列表
  const loadPickerFiles = async (
    type: "image" | "video",
    search: string,
    cursor: string | null,
    isAppend = false
  ) => {
    setPickerLoading(true);
    try {
      let queryStr = type === "image" ? "file_type:IMAGE" : "file_type:VIDEO";
      if (search.trim()) {
        queryStr += ` AND (filename:*${search}* OR alt:*${search}*)`;
      }

      const body = new FormData();
      body.append("intent", "filesList");
      body.append("fileTypeFilter", type); // 传递强类型过滤标志
      if (queryStr) body.append("query", queryStr);
      if (cursor) body.append("after", cursor);

      const res = await fetch("/app/upload", {
        method: "POST",
        body
      });
      const data = await res.json();

      const edges = data.edges || [];
      const pageInfo = data.pageInfo || { hasNextPage: false, endCursor: null };

      const files = edges.map((edge: any) => {
        const node = edge.node;
        let url = "";
        let previewUrl = "";
        if (node.image?.url) {
          url = node.image.url;
          previewUrl = node.image.url;
        } else if (node.url) {
          url = node.url;
          previewUrl = node.url;
        } else if (node.originalSource?.url) {
          url = node.originalSource.url;
          previewUrl = node.preview?.image?.url || "";
        }
        return {
          id: node.id,
          url,
          previewUrl,
          createdAt: node.createdAt,
          alt: node.alt || "",
          fileStatus: node.fileStatus
        };
      });

      if (isAppend) {
        setPickerFiles((prev) => [...prev, ...files]);
      } else {
        setPickerFiles(files);
      }
      setPickerHasNext(pageInfo.hasNextPage);
      setPickerCursor(pageInfo.endCursor);
    } catch (e) {
      console.error("加载 Shopify 媒体文件列表失败", e);
    } finally {
      setPickerLoading(false);
    }
  };

  // 选择选中项并插入编辑器光标处
  const selectPickerFile = (item: any) => {
    const isImage = pickerType === "image";
    const finalHtml = isImage 
      ? `<img src="${item.url}" style="max-width: 100%; height: auto; border-radius: 6px; margin: 12px 0; display: block; cursor: pointer;" alt="${item.alt || 'Shopify Image'}" />`
      : `<video src="${item.url}" controls style="max-width: 100%; height: auto; border-radius: 6px; margin: 12px 0; display: block; cursor: pointer;"></video>`;

    insertHtmlAtCursor(finalHtml);
    handleEditorInput();
    setShowPicker(false);
  };
  // 1. 直传并注册 Shopify CDN 资源的全套逻辑
  const uploadFileToShopify = async (file: File): Promise<string> => {
    const signForm = new FormData();
    signForm.set("intent", "stagedUploadsCreate");
    signForm.set("filename", file.name);
    signForm.set("mimeType", file.type);
    signForm.set("fileSize", file.size.toString());

    const signRes = await fetch("/app/upload", { method: "POST", body: signForm });
    if (!signRes.ok) throw new Error("获取上传凭证失败 / Failed to sign upload request");
    const signData = await signRes.json();
    if (signData.userErrors?.length) {
      throw new Error(signData.userErrors[0].message);
    }
    const target = signData.stagedTargets[0];

    // 将文件直传到 S3 / GCS
    const uploadForm = new FormData();
    target.parameters.forEach((p: { name: string; value: string }) => {
      uploadForm.append(p.name, p.value);
    });
    uploadForm.append("file", file);

    const uploadRes = await fetch(target.url, { method: "POST", body: uploadForm });
    if (!uploadRes.ok) throw new Error("直传 staged 存储桶失败 / Staged upload post failed");

    // fileCreate 注册
    const regForm = new FormData();
    regForm.set("intent", "fileCreate");
    regForm.set("resourceUrl", target.resourceUrl);
    regForm.set("mimeType", file.type);
    regForm.set("filename", file.name);

    const regRes = await fetch("/app/upload", { method: "POST", body: regForm });
    if (!regRes.ok) throw new Error("Shopify 资源注册失败 / File registration failed");
    const regData = await regRes.json();
    if (regData.userErrors?.length) {
      throw new Error(regData.userErrors[0].message);
    }
    const fileObj = regData.files[0];

    // 轮询直到文件处理成功
    let attempts = 0;
    while (attempts < 60) {
      const queryForm = new FormData();
      queryForm.set("intent", "fileQuery");
      queryForm.set("fileId", fileObj.id);

      const queryRes = await fetch("/app/upload", { method: "POST", body: queryForm });
      const queryData = await queryRes.json();

      if (queryData.status === "READY" && queryData.url) {
        return queryData.url;
      }
      if (queryData.status === "FAILED") {
        throw new Error("Shopify 处理文件失败 / Shopify failed to process file");
      }

      await new Promise((resolve) => setTimeout(resolve, 1000));
      attempts++;
    }

    throw new Error("Shopify 处理超时 / Processing timeout");
  };

  // 2. 媒体直传与占位替换分发器
  const processFileAndInsert = async (file: File) => {
    const isImage = file.type.startsWith("image");
    const tempId = `media-${Math.random().toString(36).substr(2, 9)}`;
    
    // 生成本地内存 blob url 用于瞬间回显预览，提升交互流畅感
    const tempUrl = URL.createObjectURL(file);
    const tempHtml = isImage 
      ? `<img id="${tempId}" src="${tempUrl}" style="max-width: 100%; height: auto; border-radius: 6px; margin: 12px 0; display: block; cursor: pointer; opacity: 0.55; border: 1px dashed #d9d9d9;" alt="Uploading..." />`
      : `<video id="${tempId}" src="${tempUrl}" controls style="max-width: 100%; height: auto; border-radius: 6px; margin: 12px 0; display: block; cursor: pointer; opacity: 0.55; border: 1px dashed #d9d9d9;"></video>`;

    editorRef.current?.focus();
    insertHtmlAtCursor(tempHtml);
    handleEditorInput();

    try {
      const cdnUrl = await uploadFileToShopify(file);
      
      // 上传并就绪后，直接在 DOM 中替换 src 为正式 CDN，并恢复不透明度与移除边框
      const mediaEl = editorRef.current?.querySelector(`#${tempId}`) as HTMLImageElement | HTMLVideoElement | null;
      if (mediaEl) {
        mediaEl.src = cdnUrl;
        mediaEl.style.opacity = "1";
        mediaEl.style.border = "none";
        mediaEl.removeAttribute("id");
      }
      handleEditorInput();
      
      // 释放内存中的临时 ObjectURL
      URL.revokeObjectURL(tempUrl);
    } catch (err) {
      console.warn("Shopify CDN 接口上传失败，正在自动降级为本地 Base64 方案...", err);
      
      const reader = new FileReader();
      reader.onload = (event) => {
        const base64 = event.target?.result;
        if (base64) {
          const mediaEl = editorRef.current?.querySelector(`#${tempId}`) as HTMLImageElement | HTMLVideoElement | null;
          if (mediaEl) {
            mediaEl.src = base64 as string;
            mediaEl.style.opacity = "1";
            mediaEl.style.border = "none";
            mediaEl.removeAttribute("id");
          }
          handleEditorInput();
        }
        URL.revokeObjectURL(tempUrl);
      };
      
      reader.onerror = () => {
        // 如果极度罕见地连 Base64 也失败，则清理预览并渲染文字错误框
        const mediaEl = editorRef.current?.querySelector(`#${tempId}`);
        const errMsg = err instanceof Error ? err.message : "未知错误 / Unknown error";
        const errorHtml = `<div style="padding: 12px; margin: 12px 0; background: #fff2f0; border: 1px solid #ffccc7; border-radius: 6px; color: #ff4d4f; font-size: 13px; font-family: sans-serif;">
          ❌ 媒体同步与本地读取均失败: ${errMsg}
        </div>`;
        if (mediaEl) {
          mediaEl.outerHTML = errorHtml;
        } else {
          insertHtmlAtCursor(errorHtml);
        }
        handleEditorInput();
        URL.revokeObjectURL(tempUrl);
      };
      
      reader.readAsDataURL(file);
    }
  };

  const insertImage = () => {
    setPickerType("image");
    setPickerFiles([]);
    setPickerSearch("");
    setPickerCursor(null);
    setShowPicker(true);
    // 延迟 50ms 触发，让弹窗先唤起，防 UI 阻塞感
    setTimeout(() => loadPickerFiles("image", "", null, false), 50);
  };

  const insertVideo = () => {
    setPickerType("video");
    setPickerFiles([]);
    setPickerSearch("");
    setPickerCursor(null);
    setShowPicker(true);
    setTimeout(() => loadPickerFiles("video", "", null, false), 50);
  };

  // 列表插入与脱离控制器（原生 Range 稳定版）
  const insertList = () => {
    try {
      console.log("[RichTextEditor] 准备插入/移除列表");
      restoreSelection();
      const selection = window.getSelection();
      if (!selection) return;

      let range = savedRangeRef.current;
      if (!range) {
        console.warn("[RichTextEditor] insertList: 未找到有效选区，操作中止");
        return;
      }

      // 检测当前是否已身处列表环境
      let parent = range.commonAncestorContainer as HTMLElement | null;
      let isInList = false;
      while (parent && parent !== editorRef.current) {
        if (parent.nodeName === "UL" || parent.nodeName === "LI" || parent.nodeName === "OL") {
          isInList = true;
          break;
        }
        parent = parent.parentNode as HTMLElement | null;
      }

      if (isInList) {
        // 若已有列表，执行 execCommand 转化为普通段落
        console.log("[RichTextEditor] 已在列表中，尝试退出列表状态");
        const result = document.execCommand("insertUnorderedList", false);
        console.log("[RichTextEditor] 退出列表状态结果:", result);
      } else {
        // 若没有列表，直接在该处插入新的 <ul><li> 结构并精确定位焦点
        console.log("[RichTextEditor] 未在列表中，尝试手动插入 <ul><li>");
        const listHtml = `<ul><li>&nbsp;</li></ul>`;
        
        const el = document.createElement("div");
        el.innerHTML = listHtml;
        const listNode = el.firstChild as HTMLElement;
        
        range.deleteContents();
        range.insertNode(listNode);
        
        const liNode = listNode.querySelector("li");
        if (liNode) {
          const newRange = document.createRange();
          newRange.selectNodeContents(liNode);
          newRange.collapse(false);
          selection.removeAllRanges();
          selection.addRange(newRange);
          savedRangeRef.current = newRange; // 更新保存的选区
          console.log("[RichTextEditor] 成功插入 <ul><li> 结构并聚焦");
        }
      }
      
      saveSelection(); // 操作完毕后重新保存选区
      handleEditorInput();
    } catch (err) {
      console.error("[RichTextEditor] 执行 insertList 异常:", err);
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;

    // 1. 文件粘贴（如截图粘贴）
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.indexOf("image") !== -1) {
        e.preventDefault();
        const file = items[i].getAsFile();
        if (file) {
          processFileAndInsert(file);
        }
        return;
      }
    }

    // 2. 直链 URL 粘贴（智能渲染为媒体标签）
    const pastedText = e.clipboardData.getData("text").trim();
    const isImageUrl = /\.(jpeg|jpg|gif|png|webp|svg)(?:\?.*)?$/i.test(pastedText) || /^data:image\/[a-z]+;base64,/i.test(pastedText);
    const isVideoUrl = /\.(mp4|webm|ogg)(?:\?.*)?$/i.test(pastedText) || 
                       /youtube\.com|youtu\.be|vimeo\.com|v\.shopify\.com/i.test(pastedText);

    if (isImageUrl) {
      e.preventDefault();
      const imgHtml = `<img src="${pastedText}" style="max-width: 100%; height: auto; border-radius: 6px; margin: 12px 0; display: block; cursor: pointer;" alt="Pasted Link Image" />`;
      insertHtmlAtCursor(imgHtml);
      handleEditorInput();
      return;
    }

    if (isVideoUrl) {
      e.preventDefault();
      let videoHtml = "";
      const youtubeReg = /(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?)\/|.*[?&]v=)|youtu\.be\/)([^"&?\/\s]{11})/;
      const ytMatch = pastedText.match(youtubeReg);

      if (ytMatch && ytMatch[1]) {
        const embedUrl = `https://www.youtube.com/embed/${ytMatch[1]}`;
        videoHtml = `<div class="editor-video-wrapper" style="position: relative; padding-bottom: 56.25%; height: 0; overflow: hidden; max-width: 100%; border-radius: 6px; margin: 12px 0; cursor: pointer;">
          <iframe src="${embedUrl}" frameborder="0" allowfullscreen style="position: absolute; top: 0; left: 0; width: 100%; height: 100%; border-radius: 6px; pointer-events: none;"></iframe>
        </div>`;
      } else {
        videoHtml = `<video src="${pastedText}" controls style="max-width: 100%; height: auto; border-radius: 6px; margin: 12px 0; display: block; cursor: pointer;"></video>`;
      }
      
      insertHtmlAtCursor(videoHtml);
      handleEditorInput();
      return;
    }
  };

  const handleEditorClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;

    // 点击图片
    if (target.tagName === "IMG") {
      e.preventDefault();
      const currentWidth = target.style.width || target.getAttribute("width") || "100%";
      const newWidth = prompt("请输入图片宽度（例如 100%, 50%, 400px, 300 等）：", currentWidth);
      if (newWidth !== null) {
        target.style.width = newWidth;
        target.style.height = "auto"; // 锁宽高比
        handleEditorInput();
      }
      return;
    }

    // 点击视频
    if (target.tagName === "VIDEO") {
      e.preventDefault();
      const currentWidth = target.style.width || target.getAttribute("width") || "100%";
      const newWidth = prompt("请输入视频宽度（例如 100%, 50%, 600px, 400 等）：", currentWidth);
      if (newWidth !== null) {
        target.style.width = newWidth;
        target.style.height = "auto";
        handleEditorInput();
      }
      return;
    }

    // 点击外链 YouTube 视频包装容器
    const videoWrapper = target.closest(".editor-video-wrapper") as HTMLElement | null;
    if (videoWrapper) {
      e.preventDefault();
      const currentWidth = videoWrapper.style.maxWidth || "100%";
      const newWidth = prompt("请输入视频容器最大宽度（例如 100%, 600px, 500 等）：", currentWidth);
      if (newWidth !== null) {
        videoWrapper.style.maxWidth = newWidth;
        handleEditorInput();
      }
      return;
    }
  };

  return (
    <div style={{
      border: "1px solid var(--s-color-border-base, #e3e3e3)",
      borderRadius: "8px",
      backgroundColor: "var(--s-color-bg-fill, #fff)",
      display: "flex",
      flexDirection: "column",
      minHeight: "320px",
      fontFamily: "Inter, sans-serif",
      boxShadow: "0 1px 3px rgba(0, 0, 0, 0.05)"
    }}>
      <div style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        padding: "8px 12px",
        borderBottom: "1px solid var(--s-color-border-base, #e3e3e3)",
        backgroundColor: "#f9f9f9",
        borderTopLeftRadius: "8px",
        borderTopRightRadius: "8px",
      }}>
        <span style={{ fontSize: "13px", fontWeight: 600, color: "#1a1a1a" }}>
          {label} {required && <span style={{ color: "#d72c0d" }}>*</span>}
        </span>
        <button
          type="button"
          onClick={() => setIsHtmlMode(!isHtmlMode)}
          style={{
            padding: "4px 8px",
            fontSize: "12px",
            border: "1px solid #ccc",
            borderRadius: "4px",
            background: "#fff",
            cursor: "pointer",
            color: "#616161"
          }}
        >
          {isHtmlMode ? "可视化编辑器" : "HTML代码模式"}
        </button>
      </div>

      {!isHtmlMode && (
        <div style={{
          display: "flex",
          flexWrap: "wrap",
          gap: "4px",
          padding: "6px 12px",
          borderBottom: "1px solid var(--s-color-border-base, #e3e3e3)",
          backgroundColor: "#f4f4f4",
          alignItems: "center"
        }}>
          <span onMouseDown={(e) => { e.preventDefault(); execCmd("bold"); }} style={btnStyle} title="加粗"><b>B</b></span>
          <span onMouseDown={(e) => { e.preventDefault(); execCmd("italic"); }} style={btnStyle} title="斜体"><i>I</i></span>
          <span onMouseDown={(e) => { e.preventDefault(); execCmd("underline"); }} style={btnStyle} title="下划线"><u>U</u></span>
          <div style={divStyle} />
          <span onMouseDown={(e) => { e.preventDefault(); execCmd("formatBlock", "<h3>"); }} style={btnStyle} title="标题3">H3</span>
          <span onMouseDown={(e) => { e.preventDefault(); execCmd("formatBlock", "<p>"); }} style={btnStyle} title="段落">P</span>
          <span onMouseDown={(e) => { e.preventDefault(); insertList(); }} style={btnStyle} title="列表">• 列表</span>
          <div style={divStyle} />
          <span onMouseDown={(e) => { e.preventDefault(); insertImage(); }} style={btnStyle} title="图片">
            <svg style={icoStyle} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="3" y="3" width="18" height="18" rx="2"></rect>
              <circle cx="8.5" cy="8.5" r="1.5"></circle>
              <polyline points="21 15 16 10 5 21"></polyline>
            </svg>
            图片
          </span>
          <span onMouseDown={(e) => { e.preventDefault(); insertVideo(); }} style={btnStyle} title="视频">
            <svg style={icoStyle} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <polygon points="23 7 16 12 23 17 23 7"></polygon>
              <rect x="1" y="5" width="15" height="14" rx="2" ry="2"></rect>
            </svg>
            视频
          </span>
        </div>
      )}

      <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
        {isHtmlMode ? (
          <textarea
            value={htmlValue}
            onChange={handleTextAreaChange}
            placeholder="请在此输入富文本 HTML 代码..."
            style={{
              flex: 1,
              width: "100%",
              minHeight: "260px",
              padding: "12px",
              fontSize: "13px",
              fontFamily: "monospace",
              border: "none",
              outline: "none",
              resize: "vertical",
              borderBottomLeftRadius: "8px",
              borderBottomRightRadius: "8px",
              boxSizing: "border-box"
            }}
          />
        ) : (
          <div
            ref={editorRef}
            contentEditable
            onInput={handleEditorInput}
            onPaste={handlePaste}
            onClick={(e) => { handleEditorClick(e); saveSelection("click"); }}
            onMouseUp={() => saveSelection("mouseup")}
            onKeyUp={() => saveSelection("keyup")}
            style={{
              flex: 1,
              minHeight: "260px",
              padding: "12px",
              fontSize: "14px",
              lineHeight: "1.6",
              outline: "none",
              backgroundColor: "#fff",
              borderBottomLeftRadius: "8px",
              borderBottomRightRadius: "8px",
              overflowY: "auto",
              boxSizing: "border-box"
            }}
          />
        )}
      </div>

      {showPicker && (
        <div style={{
          position: "fixed",
          inset: 0,
          backgroundColor: "rgba(0,0,0,0.6)",
          zIndex: 999999,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontFamily: "Inter, sans-serif"
        }}>
          <div style={{
            width: "min(90vw, 760px)",
            backgroundColor: "#fff",
            borderRadius: "12px",
            boxShadow: "0 10px 30px rgba(0,0,0,0.15)",
            display: "flex",
            flexDirection: "column",
            maxHeight: "85vh",
            overflow: "hidden"
          }}>
            {/* 头部 */}
            <div style={{
              padding: "16px 20px",
              borderBottom: "1px solid #eee",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center"
            }}>
              <span style={{ fontWeight: 600, fontSize: "16px", color: "#1a1a1a" }}>
                {pickerType === "image" ? "选择 Shopify 图片 (Images)" : "选择 Shopify 视频 (Videos)"}
              </span>
              <button
                type="button"
                onClick={() => setShowPicker(false)}
                style={{
                  border: "none",
                  background: "none",
                  fontSize: "20px",
                  cursor: "pointer",
                  color: "#999"
                }}
              >
                &times;
              </button>
            </div>

            {/* 本地拖拽/上传辅助带 */}
            <div style={{
              padding: "12px 20px",
              background: "#fafafa",
              borderBottom: "1px solid #eee",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "12px"
            }}>
              <span style={{ fontSize: "13px", color: "#666" }}>
                💡 也可以直接上传本地文件到 Shopify 媒体库中：
              </span>
              <button
                type="button"
                onClick={() => {
                  const input = document.createElement("input");
                  input.type = "file";
                  input.accept = pickerType === "image" ? "image/*" : "video/*";
                  input.onchange = (e) => {
                    const file = (e.target as HTMLInputElement).files?.[0];
                    if (file) {
                      setShowPicker(false); // 先关闭弹窗，交给即时预览引擎处理
                      processFileAndInsert(file);
                    }
                  };
                  input.click();
                }}
                style={{
                  padding: "6px 12px",
                  backgroundColor: "#008060",
                  color: "#fff",
                  border: "none",
                  borderRadius: "4px",
                  cursor: "pointer",
                  fontSize: "13px",
                  fontWeight: 500
                }}
              >
                上传本地文件
              </button>
            </div>

            {/* 搜索框 */}
            <div style={{ padding: "12px 20px", borderBottom: "1px solid #eee" }}>
              <input
                type="text"
                value={pickerSearch}
                onChange={(e) => {
                  setPickerSearch(e.target.value);
                  loadPickerFiles(pickerType, e.target.value, null, false);
                }}
                placeholder="🔍 按文件名或 Alt 标签检索 Shopify 媒体库..."
                style={{
                  width: "100%",
                  padding: "8px 12px",
                  borderRadius: "6px",
                  border: "1px solid #ccc",
                  outline: "none",
                  fontSize: "13px",
                  boxSizing: "border-box"
                }}
              />
            </div>

            {/* 媒体列表 */}
            <div style={{ flex: 1, overflowY: "auto", padding: "20px" }}>
              {pickerLoading && pickerFiles.length === 0 ? (
                <div style={{ textAlign: "center", padding: "40px", color: "#8c8c8c", fontSize: "14px" }}>
                  正在连接 Shopify 媒体库，检索数据...
                </div>
              ) : pickerFiles.length === 0 ? (
                <div style={{ textAlign: "center", padding: "40px", color: "#8c8c8c", fontSize: "14px" }}>
                  没有在您的 Shopify 后台检索到相匹配的已存{pickerType === "image" ? "图片" : "视频"}。
                </div>
              ) : (
                <div>
                  <div style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fill, minmax(110px, 1fr))",
                    gap: "12px"
                  }}>
                    {pickerFiles.map((item, idx) => (
                      <div
                        key={idx}
                        onClick={() => selectPickerFile(item)}
                        style={{
                          border: "1px solid #eee",
                          borderRadius: "8px",
                          overflow: "hidden",
                          aspectRatio: "1/1",
                          cursor: "pointer",
                          position: "relative",
                          backgroundColor: "#fcfcfc",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          transition: "all 0.2s ease"
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.borderColor = "#008060";
                          e.currentTarget.style.boxShadow = "0 4px 12px rgba(0,0,0,0.08)";
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.borderColor = "#eee";
                          e.currentTarget.style.boxShadow = "none";
                        }}
                      >
                        {pickerType === "image" ? (
                          <img
                            src={item.previewUrl}
                            alt={item.alt}
                            style={{
                              maxWidth: "90%",
                              maxHeight: "90%",
                              objectFit: "contain"
                            }}
                          />
                        ) : (
                          <div style={{ position: "relative", width: "100%", height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
                            {item.previewUrl ? (
                              <img
                                src={item.previewUrl}
                                alt="video preview"
                                style={{ width: "100%", height: "100%", objectFit: "cover" }}
                              />
                            ) : (
                              <svg style={{ width: "32px", height: "32px", color: "#8c8c8c" }} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                <polygon points="23 7 16 12 23 17 23 7"></polygon>
                                <rect x="1" y="5" width="15" height="14" rx="2" ry="2"></rect>
                              </svg>
                            )}
                            <span style={{
                              position: "absolute",
                              bottom: 0,
                              left: 0,
                              right: 0,
                              background: "rgba(0,0,0,0.6)",
                              color: "#fff",
                              fontSize: "10px",
                              padding: "2px 4px",
                              textAlign: "center",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap"
                            }}>
                              Video
                            </span>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>

                  {/* 翻页按钮 */}
                  {pickerHasNext && (
                    <div style={{ textAlign: "center", marginTop: "20px" }}>
                      <button
                        type="button"
                        onClick={() => loadPickerFiles(pickerType, pickerSearch, pickerCursor, true)}
                        disabled={pickerLoading}
                        style={{
                          padding: "8px 16px",
                          backgroundColor: "#fff",
                          border: "1px solid #ccc",
                          borderRadius: "6px",
                          cursor: "pointer",
                          fontSize: "13px",
                          color: "#333",
                          fontWeight: 500
                        }}
                      >
                        {pickerLoading ? "加载中..." : "加载更多 / Load More"}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* 底部 */}
            <div style={{
              padding: "12px 20px",
              borderTop: "1px solid #eee",
              display: "flex",
              justifyContent: "flex-end",
              background: "#fafafa"
            }}>
              <button
                type="button"
                onClick={() => setShowPicker(false)}
                style={{
                  padding: "8px 16px",
                  border: "1px solid #ccc",
                  borderRadius: "6px",
                  background: "#fff",
                  cursor: "pointer",
                  fontSize: "13px"
                }}
              >
                取消
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const btnStyle = {
  padding: "4px 8px",
  fontSize: "12px",
  border: "1px solid transparent",
  borderRadius: "4px",
  background: "transparent",
  cursor: "pointer",
  color: "#4a4a4a",
  display: "inline-flex",
  alignItems: "center",
  gap: "4px",
  userSelect: "none" as const,
};

const icoStyle = {
  width: "12px",
  height: "12px",
};

const divStyle = {
  width: "1px",
  height: "16px",
  background: "#e3e3e3",
  margin: "0 4px",
};

function ProductSelectField({
  field,
  value,
  products,
  onChange,
}: {
  field: FieldConfig;
  value: string;
  products: StoreProduct[];
  onChange: (key: string, value: string) => void;
}) {
  const { t } = useI18n();
  const shopify = useAppBridge() as AppBridgeWithResourcePicker;
  const selectedProducts = getSelectedProductLabels(value, products);

  const openPicker = async () => {
    try {
      const selected = await shopify.resourcePicker({
        type: "product",
        multiple: true,
        action: "select",
        selectionIds: getSelectionIdsFromHandles(
          parseProductHandles(value),
          products,
        ),
      });

      if (!selected) return;

      const handles = selected
        .map((product) => product.handle)
        .filter((handle): handle is string => Boolean(handle));

      onChange(field.key, formatProductHandles(handles));
    } catch {
      shopify.toast.show(t("common.productPickerError"), { isError: true });
    }
  };

  return (
    <s-stack gap="small">
      <s-text type="strong">{field.label}</s-text>
      <s-button variant="secondary" onClick={openPicker}>
        {selectedProducts.length > 0
          ? t("common.changeProducts")
          : t("common.selectProducts")}
      </s-button>
      {selectedProducts.length === 0 ? (
        <s-text tone="neutral">{t("common.noProducts")}</s-text>
      ) : (
        <s-stack gap="small">
          <s-text tone="neutral">
            {t("common.productsSelected", { count: selectedProducts.length })}
          </s-text>
          <s-stack direction="inline" gap="small">
            {selectedProducts.map((product) => (
              <s-badge key={product.handle}>{product.title}</s-badge>
            ))}
          </s-stack>
        </s-stack>
      )}
      <s-text tone="neutral">{t("common.productsHint")}</s-text>
    </s-stack>
  );
}

function WebComponentField({
  field,
  value,
  onChange,
}: {
  field: FieldConfig;
  value: string;
  onChange: (key: string, value: string) => void;
}) {
  if (field.inputType === "boolean") {
    return (
      <s-checkbox
        label={field.label}
        checked={value === "true"}
        onChange={(event) => {
          const target = event.currentTarget as FieldElement;
          onChange(field.key, target.checked ? "true" : "false");
        }}
      />
    );
  }

  if (field.inputType === "textarea" || field.inputType === "richtext") {
    return (
      <s-text-area
        label={field.label}
        value={value}
        placeholder={field.placeholder}
        required={field.required}
        rows={field.inputType === "richtext" ? 8 : 4}
        onInput={(event) => {
          onChange(field.key, readFieldValue(event.currentTarget as FieldElement));
        }}
      />
    );
  }

  if (field.inputType === "number") {
    return (
      <s-number-field
        label={field.label}
        value={value}
        placeholder={field.placeholder}
        required={field.required}
        onInput={(event) => {
          onChange(field.key, readFieldValue(event.currentTarget as FieldElement));
        }}
      />
    );
  }

  return (
    <s-text-field
      label={field.label}
      value={value}
      placeholder={field.placeholder}
      required={field.required}
      onInput={(event) => {
        onChange(field.key, readFieldValue(event.currentTarget as FieldElement));
      }}
    />
  );
}

function ContentField({
  field,
  value,
  products,
  categories,
  onChange,
}: {
  field: FieldConfig;
  value: string;
  products: StoreProduct[];
  categories: MetaobjectEntry[];
  onChange: (key: string, value: string) => void;
}) {
  if (field.inputType === "products") {
    return (
      <ProductSelectField
        field={field}
        value={value}
        products={products}
        onChange={onChange}
      />
    );
  }

  if (field.inputType === "category") {
    return (
      <CategorySelectField
        field={field}
        value={value}
        categories={categories}
        onChange={onChange}
      />
    );
  }

  if (field.inputType === "html") {
    return (
      <RichTextEditor
        label={field.label}
        value={value}
        required={field.required}
        onChange={(val) => onChange(field.key, val)}
      />
    );
  }

  return <WebComponentField field={field} value={value} onChange={onChange} />;
}

/* ------------------------------------------------------------------ */
/*  弹窗表单组件                                                       */
/* ------------------------------------------------------------------ */

/** 弹窗模式：新增 或 编辑 */
type ModalMode = "create" | "edit";

/** 弹窗 ID，用于 shopify.modal.show() / hide() */
const MODAL_ID = "content-form-modal";

function ContentModal({
  mode,
  config,
  values,
  products,
  categories,
  isSubmitting,
  onChange,
  onSave,
  onClose,
}: {
  mode: ModalMode;
  config: ContentTypeConfig;
  values: FieldValues;
  products: StoreProduct[];
  categories: MetaobjectEntry[];
  isSubmitting: boolean;
  onChange: (key: string, value: string) => void;
  onSave: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();

  const title =
    mode === "create"
      ? t("common.create", { name: config.singularName })
      : t("contentManager.editTitle", { name: config.singularName });

  const submitLabel =
    mode === "create"
      ? t("common.add", { name: config.singularName })
      : t("common.saveChanges");

  return (
    <Modal id={MODAL_ID} variant="large" onHide={onClose}>
      <s-box padding="base">
        <s-stack gap="base">
          {config.fields.map((field) => (
            <ContentField
              key={field.key}
              field={field}
              value={values[field.key] ?? ""}
              products={products}
              categories={categories}
              onChange={onChange}
            />
          ))}
        </s-stack>
      </s-box>
      <TitleBar title={title}>
        <button onClick={onClose}>
          {t("contentManager.cancel")}
        </button>
        <button
          variant="primary"
          onClick={onSave}
          disabled={isSubmitting}
        >
          {submitLabel}
        </button>
      </TitleBar>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/*  表格中单元格值的格式化                                              */
/* ------------------------------------------------------------------ */

/** 截断过长的文本用于表格展示 */
function truncateText(text: string, maxLength = 60): string {
  if (!text) return "—";
  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength)}…`;
}

/** 根据字段类型返回适合表格展示的摘要文本 */
function getCellValue(
  entry: MetaobjectEntry,
  field: FieldConfig,
  products: StoreProduct[],
  t: ReturnType<typeof useI18n>["t"],
): string {
  const raw = entry.fields[field.key] ?? "";

  if (field.inputType === "boolean") {
    return raw === "true" ? t("common.published") : t("common.draft");
  }

  if (field.inputType === "products") {
    const titles = getProductTitles(raw, products);
    if (titles.length === 0) return "—";
    return titles.join(", ");
  }

  if (field.inputType === "richtext") {
    return truncateText(richTextToPlainText(raw));
  }

  if (field.inputType === "html") {
    const plainText = raw.replace(/<[^>]*>/g, "");
    return truncateText(plainText);
  }

  return truncateText(raw);
}

/* ------------------------------------------------------------------ */
/*  选择要在表格中显示的列                                              */
/* ------------------------------------------------------------------ */

/** 获取表格展示的列（选前几个关键字段 + 状态） */
function getTableColumns(config: ContentTypeConfig): FieldConfig[] {
  // 始终包含 listField 对应的字段
  const columns: FieldConfig[] = [];
  const addedKeys = new Set<string>();

  // 先加入列表标识字段
  const listField = config.fields.find((f) => f.key === config.listField);
  if (listField) {
    columns.push(listField);
    addedKeys.add(listField.key);
  }

  // 再加入其他重要字段（排除排序和列表字段，最多再取 3 个）
  const skipKeys = new Set(["sort_order", "published"]);
  for (const field of config.fields) {
    if (addedKeys.has(field.key) || skipKeys.has(field.key)) continue;
    if (columns.length >= 4) break;
    columns.push(field);
    addedKeys.add(field.key);
  }

  // 最后加入发布状态列
  const publishedField = config.fields.find((f) => f.key === "published");
  if (publishedField) {
    columns.push(publishedField);
  }

  return columns;
}

/* ------------------------------------------------------------------ */
/*  主组件                                                             */
/* ------------------------------------------------------------------ */

export default function ContentManager({
  config,
  contentKey,
  entries,
  products,
  categories = [],
}: ContentManagerProps) {
  const { t, locale } = useI18n();
  const shopify = useAppBridge();
  const navigate = useNavigate();
  const fetcher = useFetcher<{ ok?: boolean; message?: string }>();

  // 弹窗状态
  const [modalMode, setModalMode] = useState<ModalMode>("create");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formValues, setFormValues] = useState<FieldValues>(() =>
    emptyValues(config),
  );

  const isSubmitting = fetcher.state !== "idle";

  const tableColumns = useMemo(() => getTableColumns(config), [config]);

  /** 判断当前内容类型是否属于内容管理的 Tabs */
  const isContentTab = (CONTENT_TAB_KEYS as readonly string[]).includes(contentKey);

  // 切换内容类型时重置状态
  useEffect(() => {
    setFormValues(emptyValues(config));
    setEditingId(null);
  }, [config.key]);

  // 提交成功后关闭弹窗
  useEffect(() => {
    if (fetcher.data?.message) {
      shopify.toast.show(fetcher.data.message, {
        isError: fetcher.data.ok === false,
      });

      if (fetcher.data.ok) {
        setFormValues(emptyValues(config));
        shopify.modal.hide(MODAL_ID);
        setEditingId(null);
      }
    }
  }, [fetcher.data, shopify, config]);

  /* ---- 弹窗操作方法 ---- */

  const openCreateModal = () => {
    setModalMode("create");
    setEditingId(null);
    setFormValues(emptyValues(config));
    shopify.modal.show(MODAL_ID);
  };

  const openEditModal = (entry: MetaobjectEntry) => {
    setModalMode("edit");
    setEditingId(entry.id);
    setFormValues(valuesFromEntry(config, entry));
    shopify.modal.show(MODAL_ID);
  };

  const closeModal = () => {
    shopify.modal.hide(MODAL_ID);
    setEditingId(null);
  };

  const updateFormValue = (key: string, value: string) => {
    setFormValues((current) => ({ ...current, [key]: value }));
  };

  /* ---- 表单提交方法 ---- */

  const handleSave = () => {
    if (modalMode === "create") {
      const formData = new FormData();
      formData.set("intent", "create");
      appendFieldValues(formData, config, formValues);
      fetcher.submit(formData, { method: "post" });
    } else if (editingId) {
      const formData = new FormData();
      formData.set("intent", "update");
      formData.set("id", editingId);
      appendFieldValues(formData, config, formValues);
      fetcher.submit(formData, { method: "post" });
    }
  };

  const submitDelete = (id: string) => {
    const formData = new FormData();
    formData.set("intent", "delete");
    formData.set("id", id);
    fetcher.submit(formData, { method: "post" });
  };

  return (
    // @ts-ignore
    <s-page heading={isContentTab ? t("nav.content") : config.heading} fullWidth>
      <s-link slot="breadcrumb-actions" href="/app">
        {t("common.helpCenter")}
      </s-link>

      {/* 仅内容管理页面显示二级导航 Tabs */}
      {isContentTab ? (
        <s-box paddingBlock="small">
          <s-stack direction="inline" gap="small">
            {CONTENT_TAB_KEYS.map((tabKey) => {
              const tabConfig = getLocalizedContentType(tabKey, locale);
              const isActive = tabKey === contentKey;
              return (
                <s-button
                  key={tabKey}
                  id={`tab-${tabKey}`}
                  variant={isActive ? "primary" : "secondary"}
                  onClick={() => navigate(tabConfig.routePath)}
                >
                  {tabConfig.heading}
                </s-button>
              );
            })}
          </s-stack>
        </s-box>
      ) : null}

      <s-section heading={t("common.all", { name: config.heading })}>
        {/* 顶部操作栏：描述 + 新增按钮 */}
        <s-stack gap="base">
          <s-stack direction="inline" gap="base">
            <s-paragraph>{config.description}</s-paragraph>
            <s-button variant="primary" onClick={openCreateModal}>
              {t("common.add", { name: config.singularName })}
            </s-button>
          </s-stack>

          {/* 数据表格 */}
          {entries.length === 0 ? (
            <s-text tone="neutral">{t("common.noEntries")}</s-text>
          ) : (
            <s-box>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr>
                    {tableColumns.map((col) => (
                      <th
                        key={col.key}
                        style={{
                          textAlign: "left",
                          padding: "12px 16px",
                          borderBottom: "1px solid var(--s-color-border-base, #e3e3e3)",
                          fontWeight: 600,
                          fontSize: "13px",
                          color: "var(--s-color-text-secondary, #616161)",
                        }}
                      >
                        {col.label}
                      </th>
                    ))}
                    <th
                      style={{
                        textAlign: "right",
                        padding: "12px 16px",
                        borderBottom: "1px solid var(--s-color-border-base, #e3e3e3)",
                        fontWeight: 600,
                        fontSize: "13px",
                        color: "var(--s-color-text-secondary, #616161)",
                      }}
                    >
                      {t("contentManager.actions")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((entry) => (
                    <tr
                      key={entry.id}
                      style={{
                        borderBottom: "1px solid var(--s-color-border-base, #e3e3e3)",
                      }}
                    >
                      {tableColumns.map((col) => (
                        <td
                          key={`${entry.id}-${col.key}`}
                          style={{
                            padding: "12px 16px",
                            fontSize: "14px",
                            verticalAlign: "middle",
                          }}
                        >
                          {col.key === "published" ? (
                            <s-badge tone={isPublished(entry) ? "success" : "warning"}>
                              {getCellValue(entry, col, products, t)}
                            </s-badge>
                          ) : (
                            getCellValue(entry, col, products, t)
                          )}
                        </td>
                      ))}

                      {/* 操作列 */}
                      <td
                        style={{
                          padding: "12px 16px",
                          textAlign: "right",
                          verticalAlign: "middle",
                        }}
                      >
                        <s-stack direction="inline" gap="base">
                          <s-button
                            tone="critical"
                            onClick={() => submitDelete(entry.id)}
                            disabled={isSubmitting}
                          >
                            {t("common.delete")}
                          </s-button>
                          <s-button
                            onClick={() => openEditModal(entry)}
                          >
                            {t("common.edit")}
                          </s-button>
                        </s-stack>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </s-box>
          )}
        </s-stack>
      </s-section>

      {/* 新增 / 编辑弹窗 */}
      <ContentModal
        mode={modalMode}
        config={config}
        values={formValues}
        products={products}
        categories={categories}
        isSubmitting={isSubmitting}
        onChange={updateFormValue}
        onSave={handleSave}
        onClose={closeModal}
      />
    </s-page>
  );
}
