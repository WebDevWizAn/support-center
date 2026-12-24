import {
  formatCategoryTags,
  parseCategoryTags,
  serializeCategoryTags,
} from "../utils/category-tags.shared";
import { useI18n } from "../i18n/use-i18n";
import "./CategorySelectField.css";

type FieldElement = HTMLElement & { values?: string[] };

export default function CategorySelectField({
  field,
  value,
  options,
  disabled,
  popoverId,
  onChange,
}: {
  field: { key: string; label: string };
  value: string;
  options: string[];
  disabled?: boolean;
  popoverId?: string;
  onChange: (key: string, value: string) => void;
}) {
  const { t } = useI18n();
  const resolvedPopoverId = popoverId ?? `category-multiselect-${field.key}`;
  const selected = parseCategoryTags(value);
  const mergedOptions = [
    ...selected.filter((name) => !options.includes(name)),
    ...options,
  ];
  const displayValue =
    selected.length > 0
      ? formatCategoryTags(value)
      : t("common.selectCategoryPlaceholder");

  return (
    <div className="category-multiselect">
      <s-stack gap="small-200">
        <s-text>{field.label}</s-text>
        <s-button
          commandFor={resolvedPopoverId}
          variant="secondary"
          icon="caret-down"
          disabled={disabled}
          inlineSize="fill"
        >
          {displayValue}
        </s-button>
        <s-popover id={resolvedPopoverId} inlineSize="320px" maxBlockSize="240px">
          <s-box padding="small">
            {mergedOptions.length === 0 ? (
              <s-text tone="neutral">{t("common.categoriesHint")}</s-text>
            ) : (
              <s-choice-list
                label={field.label}
                labelAccessibilityVisibility="exclusive"
                name={`${resolvedPopoverId}-choices`}
                multiple
                values={selected}
                disabled={disabled}
                onChange={(event) => {
                  const nextValues =
                    (event.currentTarget as FieldElement).values ?? [];
                  onChange(field.key, serializeCategoryTags(nextValues));
                }}
              >
                {mergedOptions.map((name) => (
                  <s-choice key={name} value={name}>
                    {name}
                  </s-choice>
                ))}
              </s-choice-list>
            )}
          </s-box>
        </s-popover>
        <s-text tone="neutral">
          {mergedOptions.length === 0
            ? t("common.categoriesHint")
            : t("common.selectCategory")}
        </s-text>
      </s-stack>
    </div>
  );
}
