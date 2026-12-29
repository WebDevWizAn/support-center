import type { ManagedProduct } from "../utils/products.shared";
import { productContentPath } from "../utils/product-content.shared";
import { useI18n } from "../i18n/use-i18n";

function productTipId(id: string) {
  return `product-tip-${id.replace(/[^a-zA-Z0-9_-]/g, "")}`;
}

export default function ProductCardGrid({
  products,
  editModalId,
  deleteModalId,
  busy,
  onEdit,
  onDelete,
}: {
  products: ManagedProduct[];
  editModalId: string;
  deleteModalId: string;
  busy: boolean;
  onEdit: (product: ManagedProduct) => void;
  onDelete: (product: ManagedProduct) => void;
}) {
  const { t } = useI18n();

  return (
    <s-grid gridTemplateColumns="repeat(auto-fit, minmax(240px, 1fr))" gap="base">
      {products.map((product) => (
        <s-box
          key={product.id}
          overflow="hidden"
          background="subdued"
          borderWidth="base"
          borderColor="base"
          borderRadius="base"
        >
          <s-stack>
            <s-clickable
              href={productContentPath(product.handle)}
              accessibilityLabel={t("products.manageProduct", {
                name: product.title,
              })}
              interestFor={productTipId(product.id)}
              padding="base"
            >
              <s-tooltip id={productTipId(product.id)}>{product.title}</s-tooltip>
              <s-stack gap="small">
                <s-grid
                  gridTemplateColumns="auto minmax(0, 1fr)"
                  gap="small"
                  alignItems="center"
                >
                  <s-thumbnail src={product.imageUrl || ""} alt="" size="small" />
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
            <s-divider></s-divider>
            <s-box padding="small base">
              <s-grid
                gridTemplateColumns="minmax(0, 1fr) minmax(0, 1fr)"
                gap="base"
                alignItems="center"
              >
                <s-button
                  variant="tertiary"
                  inlineSize="fill"
                  commandFor={editModalId}
                  command="--show"
                  onClick={() => onEdit(product)}
                >
                  {t("common.edit")}
                </s-button>
                <s-button
                  variant="tertiary"
                  tone="critical"
                  inlineSize="fill"
                  disabled={busy}
                  commandFor={deleteModalId}
                  command="--show"
                  onClick={() => onDelete(product)}
                >
                  {t("common.delete")}
                </s-button>
              </s-grid>
            </s-box>
          </s-stack>
        </s-box>
      ))}
    </s-grid>
  );
}
