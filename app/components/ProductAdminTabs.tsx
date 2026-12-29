import { useNavigate } from "react-router";
import { useI18n } from "../i18n/use-i18n";

export default function ProductAdminTabs({
  active,
}: {
  active: "products" | "categories";
}) {
  const { t } = useI18n();
  const navigate = useNavigate();

  return (
    <s-box paddingBlock="small">
      <s-stack direction="inline" gap="small">
        <s-button
          variant={active === "products" ? "primary" : "secondary"}
          onClick={() => navigate("/app")}
        >
          {t("productAdmin.tabProducts")}
        </s-button>
        <s-button
          variant={active === "categories" ? "primary" : "secondary"}
          onClick={() => navigate("/app/categories")}
        >
          {t("nav.categories")}
        </s-button>
      </s-stack>
    </s-box>
  );
}
