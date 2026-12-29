import { useEffect, useMemo, useRef, useState } from "react";
import { useFetcher, useNavigate, useSearchParams } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import {
  getLocalizedContentType,
  TRANSLATABLE_FIELD_KEYS,
  type ContentTypeConfig,
  type ContentTypeKey,
  type FieldConfig,
} from "../models/content-types";
import type { StoreProduct } from "../utils/products.shared";
import type { ContentLanguageOption } from "../utils/translations.shared";
import {
  TRANSLATION_TAB_KEYS,
  type TranslationStatus,
  type TranslationWorkspaceEntry,
} from "../utils/translation-workspace.shared";
import { repairHtmlMediaSizingFromSource } from "../utils/html-images.shared";
import { isRichTextJson, richTextToHtml, richTextToPlainText } from "../utils/rich-text.shared";
import { useI18n } from "../i18n/use-i18n";
import CategorySelectField from "./CategorySelectField";
import RichTextEditor from "./RichTextEditor";
import { uploadFileToShopify } from "./rich-text/shopify-media";
import "./TranslationWorkspace.css";

type FieldElement = HTMLElement & { value?: string };
type DropZoneElement = HTMLElement & { files?: File[]; value?: string };

function readFieldValue(element: FieldElement | null): string {
  return element?.value ?? "";
}

function sourcePreview(field: FieldConfig, value: string): string {
  if (!value) return "";
  if (field.inputType === "html" || field.inputType === "richtext" || field.inputType === "textarea") {
    return isRichTextJson(value) ? richTextToHtml(value) : value;
  }
  return value;
}

function editorValue(field: FieldConfig, value: string): string {
  if (!value) return "";
  if (field.inputType === "html" || field.inputType === "richtext") {
    return isRichTextJson(value) ? richTextToHtml(value) : value;
  }
  return value;
}

function statusTone(
  status: TranslationStatus,
): "success" | "info" | "warning" | "critical" {
  if (status === "translated") return "success";
  if (status === "partial") return "info";
  if (status === "outdated") return "critical";
  return "warning";
}

function statusLabel(
  status: TranslationStatus,
  t: (key: string) => string,
): string {
  if (status === "translated") return t("contentManager.translated");
  if (status === "partial") return t("contentManager.partial");
  if (status === "outdated") return t("translations.outdated");
  return t("contentManager.untranslated");
}

function FileUploadField({
  field,
  value,
  disabled,
  onChange,
}: {
  field: FieldConfig;
  value: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const { t } = useI18n();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");

  const upload = async (file: File, dropZone: DropZoneElement) => {
    setUploading(true);
    setError("");
    try {
      const url = await uploadFileToShopify(file);
      onChange(url);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("messages.somethingWrong"));
    } finally {
      setUploading(false);
      dropZone.value = "";
    }
  };

  return (
    <s-stack gap="small">
      <s-drop-zone
        label={field.label}
        accept=".pdf,application/pdf"
        disabled={uploading || disabled}
        error={error || undefined}
        onChange={(event) => {
          const dropZone = event.currentTarget as DropZoneElement;
          const file = dropZone.files?.[0];
          if (!file) return;
          void upload(file, dropZone);
        }}
        onDropRejected={() => {
          setError(t("contentManager.pdfHint"));
        }}
      ></s-drop-zone>
      {uploading ? <s-text tone="neutral">{t("contentManager.uploadingPdf")}</s-text> : null}
      {value ? (
        <s-link href={value} target="_blank">
          {t("contentManager.viewPdf")}
        </s-link>
      ) : (
        <s-text tone="neutral">{t("contentManager.pdfHint")}</s-text>
      )}
    </s-stack>
  );
}

function SourceFileField({ field, value }: { field: FieldConfig; value: string }) {
  const { t } = useI18n();
  return (
    <s-stack gap="small">
      <s-text type="strong">{field.label}</s-text>
      {value ? (
        <s-link href={value} target="_blank">
          {t("contentManager.viewPdf")}
        </s-link>
      ) : (
        <s-text color="subdued">{t("translations.emptySource")}</s-text>
      )}
    </s-stack>
  );
}

export default function TranslationWorkspace({
  contentKey,
  config,
  languages,
  selectedLanguage,
  defaultLanguage,
  products,
  productHandle,
  productTitle,
  entries,
  selectedEntry,
  tagOptions,
}: {
  contentKey: ContentTypeKey;
  config: ContentTypeConfig;
  languages: ContentLanguageOption[];
  selectedLanguage: ContentLanguageOption;
  defaultLanguage: string;
  products: StoreProduct[];
  productHandle: string;
  productTitle: string;
  entries: TranslationWorkspaceEntry[];
  selectedEntry: TranslationWorkspaceEntry | null;
  tagOptions: Array<{ source: string; translated: string }>;
}) {
  const { t, locale } = useI18n();
  const shopify = useAppBridge();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const fetcher = useFetcher<{
    ok?: boolean;
    message?: string;
    keepOpen?: boolean;
    translatedValues?: Record<string, string>;
  }>();
  const aiFetcher = useFetcher<{ ok?: boolean; message?: string }>();
  const aiWaiter = useRef<{
    resolve: (value: { ok?: boolean; message?: string }) => void;
  } | null>(null);
  const aiSawBusy = useRef(false);
  const [query, setQuery] = useState(searchParams.get("q") ?? "");
  const [statusFilter, setStatusFilter] = useState(searchParams.get("status") ?? "all");
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [aiBulkProgress, setAiBulkProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);

  const translatableFields = config.fields.filter((field) =>
    TRANSLATABLE_FIELD_KEYS[contentKey].includes(field.key),
  );

  useEffect(() => {
    if (!selectedEntry) {
      setDraft({});
      return;
    }
    const next: Record<string, string> = {};
    for (const field of translatableFields) {
      const translated = editorValue(
        field,
        selectedEntry.translation[field.key] ?? "",
      );
      const source = sourcePreview(field, selectedEntry.source[field.key] ?? "");
      next[field.key] = translated
        ? repairHtmlMediaSizingFromSource(source, translated)
        : translated;
    }
    setDraft(next);
  }, [selectedEntry, contentKey]);

  useEffect(() => {
    if (!fetcher.data?.message) return;
    shopify.toast.show(fetcher.data.message, { isError: !fetcher.data.ok });
    if (fetcher.data.ok && fetcher.data.translatedValues && selectedEntry) {
      const next = { ...draft };
      for (const field of translatableFields) {
        const value = fetcher.data.translatedValues[field.key];
        if (typeof value === "string") {
          const translated = editorValue(field, value);
          const source = sourcePreview(
            field,
            selectedEntry.source[field.key] ?? "",
          );
          next[field.key] = translated
            ? repairHtmlMediaSizingFromSource(source, translated)
            : translated;
        }
      }
      setDraft(next);
    }
  }, [fetcher.data]);

  const visibleEntries = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return entries.filter((entry) => {
      if (statusFilter !== "all" && entry.status !== statusFilter) return false;
      if (!needle) return true;
      const haystack = [
        entry.title,
        entry.productLabel,
        ...Object.values(entry.source),
        ...Object.values(entry.translation),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(needle);
    });
  }, [entries, query, statusFilter]);

  const sidebarEntries = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return entries;
    return entries.filter((entry) => {
      const haystack = [
        entry.title,
        entry.productLabel,
        ...Object.values(entry.source),
        ...Object.values(entry.translation),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(needle);
    });
  }, [entries, query]);

  const workspacePath = (next: Record<string, string | null>) => {
    const params = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(next)) {
      if (!value) params.delete(key);
      else params.set(key, value);
    }
    const search = params.toString();
    return `/app/translations/${selectedLanguage.code}${search ? `?${search}` : ""}`;
  };

  const saveTranslation = () => {
    if (!selectedEntry) return;
    const formData = new FormData();
    formData.set("intent", "save");
    formData.set("id", selectedEntry.id);
    formData.set("contentKey", contentKey);
    for (const field of translatableFields) {
      formData.set(field.key, draft[field.key] ?? "");
    }
    fetcher.submit(formData, { method: "post" });
  };

  const runAiTranslate = () => {
    if (!selectedEntry) return;
    const formData = new FormData();
    formData.set("intent", "ai-translate");
    formData.set("id", selectedEntry.id);
    formData.set("contentKey", contentKey);
    fetcher.submit(formData, { method: "post" });
  };

  useEffect(() => {
    if (!aiWaiter.current) return;
    if (aiFetcher.state !== "idle") {
      aiSawBusy.current = true;
      return;
    }
    if (!aiSawBusy.current) return;
    aiWaiter.current.resolve(aiFetcher.data ?? {});
    aiWaiter.current = null;
    aiSawBusy.current = false;
  }, [aiFetcher.state, aiFetcher.data]);

  const submitAiSave = (id: string) => {
    const formData = new FormData();
    formData.set("intent", "ai-translate-save");
    formData.set("id", id);
    formData.set("contentKey", contentKey);
    return new Promise<{ ok?: boolean; message?: string }>((resolve) => {
      aiSawBusy.current = false;
      aiWaiter.current = { resolve };
      aiFetcher.submit(formData, { method: "post" });
    });
  };

  const runAiTranslateAll = async () => {
    const pending = visibleEntries.filter((entry) => entry.status !== "translated");
    if (pending.length === 0) {
      shopify.toast.show(t("messages.aiTranslateNone"));
      return;
    }
    setAiBulkProgress({ done: 0, total: pending.length });
    let completed = 0;
    try {
      for (const entry of pending) {
        const result = await submitAiSave(entry.id);
        if (!result.ok) {
          throw new Error(result.message || t("messages.somethingWrong"));
        }
        completed += 1;
        setAiBulkProgress({ done: completed, total: pending.length });
      }
      shopify.toast.show(t("messages.aiTranslateDone", { count: completed }));
      navigate(workspacePath({ id: selectedEntry?.id ?? null }), { replace: true });
    } catch (error) {
      shopify.toast.show(
        t("messages.aiTranslateFailed", {
          message: error instanceof Error ? error.message : t("messages.somethingWrong"),
        }),
        { isError: true },
      );
    } finally {
      setAiBulkProgress(null);
    }
  };

  if (selectedEntry) {
    return (
      <s-page
        heading={t("translations.editorHeading", {
          name: selectedEntry.title,
          language: selectedLanguage.label,
        })}
        inlineSize="large"
      >
        <s-link slot="breadcrumb-actions" href={workspacePath({ id: null })}>
          {t("translations.backToList")}
        </s-link>
        <div className="translation-workspace">
          <div className="translation-workspace__sidebar">
            <s-section heading={t("translations.sidebarHeading")}>
            <s-stack gap="base">
              <s-select
                label={t("contentManager.language")}
                value={selectedLanguage.code}
                onChange={(event) => {
                  const next = readFieldValue(event.currentTarget as FieldElement);
                  const params = new URLSearchParams(searchParams);
                  params.delete("id");
                  const search = params.toString();
                  navigate(`/app/translations/${next}${search ? `?${search}` : ""}`);
                }}
              >
                {languages.map((language) => (
                  <s-option key={language.code} value={language.code}>
                    {language.label}
                  </s-option>
                ))}
              </s-select>
              <s-select
                label={t("translations.columnResource")}
                value={contentKey}
                onChange={(event) => {
                  const next = readFieldValue(event.currentTarget as FieldElement);
                  navigate(workspacePath({ type: next, id: null }));
                }}
              >
                {TRANSLATION_TAB_KEYS.map((tabKey) => (
                  <s-option key={tabKey} value={tabKey}>
                    {getLocalizedContentType(tabKey, locale).heading}
                  </s-option>
                ))}
              </s-select>
              <s-search-field
                label={t("translations.sidebarSearch")}
                labelAccessibilityVisibility="exclusive"
                placeholder={t("translations.sidebarSearch")}
                value={query}
                onChange={(event) =>
                  setQuery(readFieldValue(event.currentTarget as FieldElement))
                }
              ></s-search-field>
              {sidebarEntries.length === 0 ? (
                <s-text color="subdued">{t("translations.sidebarEmpty")}</s-text>
              ) : (
                <div className="translation-sidebar">
                  {sidebarEntries.map((entry) => {
                    const title = richTextToPlainText(entry.title) || entry.title;
                    const current = entry.id === selectedEntry.id;
                    return (
                      <s-clickable
                        key={entry.id}
                        href={workspacePath({ id: entry.id })}
                        accessibilityLabel={title}
                        padding="small"
                        background={current ? "subdued" : "base"}
                        borderRadius="base"
                        inlineSize="100%"
                      >
                        <s-stack gap="small-200" alignItems="start">
                          {current ? (
                            <s-text type="strong">{title}</s-text>
                          ) : (
                            <s-text>{title}</s-text>
                          )}
                          <s-stack direction="inline">
                            <s-badge tone={statusTone(entry.status)}>
                              {statusLabel(entry.status, t)}
                            </s-badge>
                          </s-stack>
                        </s-stack>
                      </s-clickable>
                    );
                  })}
                </div>
              )}
            </s-stack>
            </s-section>
            <div className="translation-workspace__actions">
              <s-button
                variant="primary"
                onClick={saveTranslation}
                loading={fetcher.state !== "idle" && fetcher.formData?.get("intent") === "save"}
                disabled={!selectedLanguage.available || fetcher.state !== "idle"}
              >
                {t("common.saveChanges")}
              </s-button>
              <s-button
                onClick={runAiTranslate}
                loading={
                  fetcher.state !== "idle" &&
                  fetcher.formData?.get("intent") === "ai-translate"
                }
                disabled={!selectedLanguage.available || fetcher.state !== "idle"}
              >
                {t("contentManager.aiTranslate")}
              </s-button>
            </div>
          </div>
          <s-section>
            <s-stack gap="base">
              {selectedEntry.outdatedKeys.length > 0 ? (
                <s-banner tone="warning">{t("translations.outdatedBanner")}</s-banner>
              ) : null}
              <div className="translation-editor">
                <div className="translation-editor__pane translation-editor__pane--source">
                  <s-heading>{defaultLanguage}</s-heading>
                  <s-stack gap="base">
                    {translatableFields.map((field) => {
                      const sourceValue = editorValue(
                        field,
                        selectedEntry.source[field.key] ?? "",
                      );
                      const htmlField =
                        field.inputType === "html" || field.inputType === "richtext";
                      if (htmlField) {
                        return (
                          <RichTextEditor
                            key={`source-${selectedEntry.id}-${field.key}`}
                            label={field.label}
                            value={sourceValue}
                            readOnly
                            onChange={() => {}}
                          />
                        );
                      }
                      if (field.inputType === "category") {
                        return (
                          <CategorySelectField
                            key={`source-${selectedEntry.id}-${field.key}`}
                            field={field}
                            value={sourceValue}
                            options={tagOptions.map((option) => option.source)}
                            disabled
                            popoverId={`category-multiselect-source-${selectedEntry.id}`}
                            onChange={() => {}}
                          />
                        );
                      }
                      if (field.inputType === "textarea") {
                        return (
                          <s-text-area
                            key={`source-${field.key}`}
                            label={field.label}
                            value={sourceValue}
                            readOnly
                          ></s-text-area>
                        );
                      }
                      if (field.inputType === "file") {
                        return (
                          <SourceFileField
                            key={`source-${field.key}`}
                            field={field}
                            value={sourceValue}
                          />
                        );
                      }
                      return (
                        <s-text-field
                          key={`source-${field.key}`}
                          label={field.label}
                          value={sourceValue}
                          readOnly
                        ></s-text-field>
                      );
                    })}
                  </s-stack>
                </div>
                <div className="translation-editor__pane">
                  <s-heading>{selectedLanguage.label}</s-heading>
                  <s-stack gap="base">
                    {translatableFields.map((field) => {
                      const htmlField =
                        field.inputType === "html" || field.inputType === "richtext";
                      if (htmlField) {
                        return (
                          <RichTextEditor
                            key={`target-${selectedEntry.id}-${field.key}`}
                            label={field.label}
                            value={draft[field.key] ?? ""}
                            onChange={(value) =>
                              setDraft((current) => ({ ...current, [field.key]: value }))
                            }
                          />
                        );
                      }
                      if (field.inputType === "category") {
                        return (
                          <CategorySelectField
                            key={`target-${selectedEntry.id}-${field.key}`}
                            field={field}
                            value={draft[field.key] ?? ""}
                            options={tagOptions.map((option) => option.translated)}
                            popoverId={`category-multiselect-target-${selectedEntry.id}`}
                            onChange={(_key, value) =>
                              setDraft((current) => ({ ...current, [field.key]: value }))
                            }
                          />
                        );
                      }
                      if (field.inputType === "textarea") {
                        return (
                          <s-text-area
                            key={`target-${field.key}`}
                            label={field.label}
                            value={draft[field.key] ?? ""}
                            onChange={(event) =>
                              setDraft((current) => ({
                                ...current,
                                [field.key]: readFieldValue(event.currentTarget as FieldElement),
                              }))
                            }
                          ></s-text-area>
                        );
                      }
                      if (field.inputType === "file") {
                        return (
                          <FileUploadField
                            key={`target-${selectedEntry.id}-${field.key}`}
                            field={field}
                            value={draft[field.key] ?? ""}
                            disabled={!selectedLanguage.available}
                            onChange={(value) =>
                              setDraft((current) => ({ ...current, [field.key]: value }))
                            }
                          />
                        );
                      }
                      return (
                        <s-text-field
                          key={`target-${field.key}`}
                          label={field.label}
                          value={draft[field.key] ?? ""}
                          onChange={(event) =>
                            setDraft((current) => ({
                              ...current,
                              [field.key]: readFieldValue(event.currentTarget as FieldElement),
                            }))
                          }
                        ></s-text-field>
                      );
                    })}
                  </s-stack>
                </div>
              </div>
            </s-stack>
          </s-section>
        </div>
      </s-page>
    );
  }

  return (
    <s-page
      heading={t("translations.languageHeading", { language: selectedLanguage.label })}
      inlineSize="large"
    >
      <s-link slot="breadcrumb-actions" href="/app/translations">
        {t("nav.translations")}
      </s-link>
      <s-section>
        <s-stack gap="base">
          <s-paragraph>{t("translations.languageIntro")}</s-paragraph>
          {!selectedLanguage.available ? (
            <s-banner tone="warning">{t("contentManager.localeUnavailable")}</s-banner>
          ) : null}
          <s-grid gridTemplateColumns="1fr 1fr 1fr" gap="base">
            <s-select
              label={t("contentManager.language")}
              value={selectedLanguage.code}
              onChange={(event) => {
                const next = readFieldValue(event.currentTarget as FieldElement);
                const params = new URLSearchParams(searchParams);
                params.delete("id");
                const search = params.toString();
                navigate(`/app/translations/${next}${search ? `?${search}` : ""}`);
              }}
            >
              {languages.map((language) => (
                <s-option key={language.code} value={language.code}>
                  {language.label}
                </s-option>
              ))}
            </s-select>
            {contentKey !== "category" ? (
              <s-select
                label={t("translations.productFilter")}
                value={productHandle || "all"}
                onChange={(event) => {
                  const next = readFieldValue(event.currentTarget as FieldElement);
                  navigate(workspacePath({ product: next === "all" ? null : next, id: null }));
                }}
              >
                <s-option value="all">{t("translations.allProducts")}</s-option>
                {products.map((product) => (
                  <s-option key={product.id} value={product.handle}>
                    {product.title}
                  </s-option>
                ))}
              </s-select>
            ) : (
              <s-box></s-box>
            )}
            <s-select
              label={t("translations.statusFilter")}
              value={statusFilter}
              onChange={(event) =>
                setStatusFilter(readFieldValue(event.currentTarget as FieldElement) || "all")
              }
            >
              <s-option value="all">{t("translations.statusAll")}</s-option>
              <s-option value="untranslated">{t("contentManager.untranslated")}</s-option>
              <s-option value="partial">{t("contentManager.partial")}</s-option>
              <s-option value="translated">{t("contentManager.translated")}</s-option>
              <s-option value="outdated">{t("translations.outdated")}</s-option>
            </s-select>
          </s-grid>
          <s-search-field
            label={t("translations.search")}
            labelAccessibilityVisibility="exclusive"
            placeholder={t("translations.searchPlaceholder")}
            value={query}
            onChange={(event) =>
              setQuery(readFieldValue(event.currentTarget as FieldElement))
            }
          ></s-search-field>
          <s-stack direction="inline" gap="small">
            {TRANSLATION_TAB_KEYS.map((tabKey) => (
              <s-button
                key={tabKey}
                variant={tabKey === contentKey ? "primary" : "secondary"}
                onClick={() => navigate(workspacePath({ type: tabKey, id: null }))}
              >
                {getLocalizedContentType(tabKey, locale).heading}
              </s-button>
            ))}
          </s-stack>
          {productHandle ? (
            <s-text color="subdued">
              {t("translations.filteredProduct", { name: productTitle })}
            </s-text>
          ) : null}
          <s-stack direction="inline" gap="small" alignItems="center">
            <s-button
              variant="primary"
              onClick={() => {
                void runAiTranslateAll();
              }}
              disabled={!selectedLanguage.available || Boolean(aiBulkProgress)}
              loading={Boolean(aiBulkProgress)}
            >
              {aiBulkProgress
                ? t("contentManager.aiTranslating", aiBulkProgress)
                : t("contentManager.aiTranslateAll")}
            </s-button>
            <s-text color="subdued">
              {t("translations.visibleCount", { count: visibleEntries.length })}
            </s-text>
          </s-stack>
        </s-stack>
      </s-section>
      <s-section padding="none">
        {visibleEntries.length === 0 ? (
          <s-box padding="base">
            <s-text tone="neutral">{t("translations.emptyList")}</s-text>
          </s-box>
        ) : (
          <s-table>
            <s-table-header-row>
              <s-table-header listSlot="primary">
                {contentKey === "category"
                  ? t("fields.name.label")
                  : contentKey === "faq"
                    ? t("fields.question.label")
                    : t("fields.title.label")}
              </s-table-header>
              {contentKey !== "category" ? (
                <s-table-header>{t("translations.columnProduct")}</s-table-header>
              ) : null}
              <s-table-header listSlot="secondary">{t("translations.columnStatus")}</s-table-header>
              <s-table-header>{t("contentManager.actions")}</s-table-header>
            </s-table-header-row>
            <s-table-body>
              {visibleEntries.map((entry) => (
                <s-table-row key={entry.id}>
                  <s-table-cell>
                    {richTextToPlainText(entry.title) || entry.title}
                  </s-table-cell>
                  {contentKey !== "category" ? (
                    <s-table-cell>{entry.productLabel}</s-table-cell>
                  ) : null}
                  <s-table-cell>
                    <s-badge tone={statusTone(entry.status)}>
                      {statusLabel(entry.status, t)}
                    </s-badge>
                  </s-table-cell>
                  <s-table-cell>
                    <s-button
                      onClick={() => navigate(workspacePath({ id: entry.id }))}
                    >
                      {t("translations.translate")}
                    </s-button>
                  </s-table-cell>
                </s-table-row>
              ))}
            </s-table-body>
          </s-table>
        )}
      </s-section>
    </s-page>
  );
}
