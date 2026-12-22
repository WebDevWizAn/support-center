import { useState } from "react";
import {
  productMatchesSearch,
  type ProductCardData,
} from "../utils/products.shared";
import { productContentPath } from "../utils/product-content.shared";
import { useI18n } from "../i18n/use-i18n";

type FieldElement = HTMLElement & { value?: string; checked?: boolean };

function productTipId(id: string) {
  return `product-tip-${id.replace(/[^a-zA-Z0-9_-]/g, "")}`;
}

export default function ProductCardGrid({
  products,
}: {
  products: ProductCardData[];
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [onlyWithContent, setOnlyWithContent] = useState(false);
  const visibleProducts = products.filter((product) => {
    if (onlyWithContent && product.contentCount <= 0) return false;
    return productMatchesSearch(product, query);
  });

  if (products.length === 0) {
    return <s-text tone="neutral">{t("products.noProducts")}</s-text>;
  }

  return (
    <s-stack gap="base">
      <s-grid
        gridTemplateColumns="minmax(0, 1fr) auto"
        gap="base"
        alignItems="center"
      >
        <s-search-field
          label={t("products.searchLabel")}
          labelAccessibilityVisibility="exclusive"
          placeholder={t("products.searchPlaceholder")}
          value={query}
          onInput={(event) => {
            setQuery((event.currentTarget as FieldElement).value ?? "");
          }}
          onChange={(event) => {
            setQuery((event.currentTarget as FieldElement).value ?? "");
          }}
        ></s-search-field>
        <s-switch
          label={t("products.onlyWithContent")}
          checked={onlyWithContent}
          onChange={(event) => {
            setOnlyWithContent(
              Boolean((event.currentTarget as FieldElement).checked),
            );
          }}
        ></s-switch>
      </s-grid>
      {visibleProducts.length === 0 ? (
        <s-text tone="neutral">
          {onlyWithContent && !query.trim()
            ? t("products.noProductsWithContent")
            : t("products.noMatches")}
        </s-text>
      ) : (
        <s-grid
          gridTemplateColumns="repeat(auto-fit, minmax(240px, 1fr))"
          gap="base"
        >
          {visibleProducts.map((product) => (
            <s-clickable
              key={product.id}
              href={productContentPath(product.handle)}
              accessibilityLabel={t("products.manageProduct", {
                name: product.title,
              })}
              interestFor={productTipId(product.id)}
              overflow="hidden"
              background="subdued"
              borderWidth="base"
              borderColor="base"
              borderRadius="base"
              padding="base"
            >
              <s-tooltip id={productTipId(product.id)}>{product.title}</s-tooltip>
              <s-stack gap="small">
                <s-grid
                  gridTemplateColumns={
                    product.imageUrl ? "auto minmax(0, 1fr)" : "minmax(0, 1fr)"
                  }
                  gap="small"
                  alignItems="center"
                >
                  {product.imageUrl ? (
                    <s-thumbnail
                      src={product.imageUrl}
                      alt=""
                      size="small"
                    />
                  ) : null}
                  <s-heading lineClamp={1}>{product.title}</s-heading>
                </s-grid>
                <s-stack
                  direction="inline"
                  justifyContent="space-between"
                  alignItems="center"
                >
                  <s-badge>
                    {t("products.contentCount", { count: product.contentCount })}
                  </s-badge>
                  <s-text type="strong">{t("products.contentDetail")}</s-text>
                </s-stack>
              </s-stack>
            </s-clickable>
          ))}
        </s-grid>
      )}
    </s-stack>
  );
}
