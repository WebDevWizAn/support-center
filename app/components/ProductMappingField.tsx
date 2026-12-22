import { useMemo, useState } from "react";
import type { StoreProduct } from "../utils/products.shared";
import {
  findProductByExactId,
  getProductNumericId,
  productMatchesSearch,
} from "../utils/products.shared";
import { useI18n } from "../i18n/use-i18n";

type FieldElement = HTMLElement & { value?: string };

function readFieldValue(element: FieldElement | null): string {
  return element?.value ?? "";
}

export default function ProductMappingField({
  productName,
  products,
  value,
  onChange,
}: {
  productName: string;
  products: StoreProduct[];
  value: string;
  onChange: (handle: string) => void;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const selected = products.find((product) => product.handle === value) ?? null;

  const filteredProducts = useMemo(
    () => products.filter((product) => productMatchesSearch(product, query)),
    [products, query],
  );

  const options = useMemo(() => {
    if (
      selected &&
      !filteredProducts.some((product) => product.handle === selected.handle)
    ) {
      return [selected, ...filteredProducts];
    }
    return filteredProducts;
  }, [filteredProducts, selected]);

  const applyQuery = (nextQuery: string) => {
    setQuery(nextQuery);
    const exactMatch = findProductByExactId(products, nextQuery);
    if (exactMatch) {
      onChange(exactMatch.handle);
    }
  };

  return (
    <s-stack gap="small">
      <s-search-field
        label={t("zendeskImport.mappingSearchLabel", { name: productName })}
        placeholder={t("zendeskImport.mappingSearchPlaceholder")}
        value={query}
        onInput={(event) => {
          applyQuery(readFieldValue(event.currentTarget as FieldElement));
        }}
        onChange={(event) => {
          applyQuery(readFieldValue(event.currentTarget as FieldElement));
        }}
      ></s-search-field>
      <s-select
        label={t("zendeskImport.mappingLabel", { name: productName })}
        labelAccessibilityVisibility="exclusive"
        value={value}
        placeholder={t("zendeskImport.mappingPlaceholder")}
        onChange={(event) => {
          onChange(readFieldValue(event.currentTarget as FieldElement));
        }}
      >
        <s-option value="">{t("zendeskImport.mappingPlaceholder")}</s-option>
        {options.map((product) => (
          <s-option key={product.handle} value={product.handle}>
            {t("zendeskImport.mappingOption", {
              title: product.title,
              id: getProductNumericId(product.id),
            })}
          </s-option>
        ))}
      </s-select>
      {query.trim() && filteredProducts.length === 0 ? (
        <s-text tone="neutral">{t("zendeskImport.mappingNoMatches")}</s-text>
      ) : null}
      {selected ? (
        <s-text tone="neutral">
          {t("zendeskImport.mappingSelected", {
            title: selected.title,
            id: getProductNumericId(selected.id),
          })}
        </s-text>
      ) : null}
    </s-stack>
  );
}
