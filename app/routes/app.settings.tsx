import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useActionData, useLoaderData, useNavigation, useSubmit } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import { getSessionLocale, resolveLocale } from "../i18n/index.server";
import { useI18n } from "../i18n/use-i18n";
import type { Locale } from "../i18n/types";
import { useEffect, useState } from "react";
import prisma from "../db.server";

/* ---- 支持的语言列表 ---- */
const SUPPORTED_LOCALES: { value: Locale; label: string; flag: string }[] = [
  { value: "en", label: "English", flag: "🇺🇸" },
  { value: "zh-CN", label: "中文（简体）", flag: "🇨🇳" },
];

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const locale = getSessionLocale(session, request);
  return { locale };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const formData = await request.formData();
  const newLocale = String(formData.get("locale") ?? "en");
  const resolvedLocale = resolveLocale(newLocale);

  /* 更新 Session 数据库中的语言偏好，避开第三方 Cookie 限制 */
  await prisma.session.update({
    where: { id: session.id },
    data: { locale: resolvedLocale },
  });

  return { ok: true, locale: resolvedLocale };
};

export default function SettingsPage() {
  const { locale: currentLocale } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const submit = useSubmit();
  const { t } = useI18n();

  // 本地组件状态，记录用户在表单里选择的语言。优先读取本地 localStorage。
  const [selectedLocale, setSelectedLocale] = useState<Locale>(currentLocale);

  // 加载时根据本地缓存校准表单选中项
  useEffect(() => {
    const localLocale = localStorage.getItem("hc_locale") as Locale | null;
    if (localLocale && (localLocale === "en" || localLocale === "zh-CN")) {
      setSelectedLocale(localLocale);
    }
  }, [currentLocale]);

  /* 提交保存动作 */
  const handleSave = () => {
    localStorage.setItem("hc_locale", selectedLocale);
    const formData = new FormData();
    formData.set("locale", selectedLocale);
    submit(formData, { method: "post" });
  };

  /* action 成功后，强制刷新页面以加载新的翻译资源 */
  useEffect(() => {
    if (actionData?.ok) {
      window.location.reload();
    }
  }, [actionData]);

  const isSaving = navigation.state === "submitting";

  return (
    <s-page heading={t("settings.title")}>
      <s-link slot="breadcrumb-actions" href="/app">
        {t("common.helpCenter")}
      </s-link>

      <s-section heading={t("settings.languageHeading")}>
        <s-stack gap="base">
          <s-paragraph>{t("settings.languageDescription")}</s-paragraph>

          <s-stack gap="base">
            {/* 语言单选列表 */}
            {SUPPORTED_LOCALES.map(({ value, label, flag }) => (
              <div
                key={value}
                style={{ display: "flex", alignItems: "center", gap: "12px" }}
              >
                <input
                  type="radio"
                  id={`locale-${value}`}
                  name="locale"
                  value={value}
                  checked={selectedLocale === value}
                  onChange={() => setSelectedLocale(value)}
                  style={{ width: "18px", height: "18px", cursor: "pointer" }}
                />
                <label
                  htmlFor={`locale-${value}`}
                  style={{
                    fontSize: "16px",
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                  }}
                >
                  <span style={{ fontSize: "20px" }}>{flag}</span>
                  <span>{label}</span>
                  {currentLocale === value && (
                    <s-badge tone="success">{t("settings.current")}</s-badge>
                  )}
                </label>
              </div>
            ))}

            <s-button variant="primary" onClick={handleSave} disabled={isSaving}>
              {isSaving ? t("settings.saving") : t("settings.saveLanguage")}
            </s-button>
          </s-stack>
        </s-stack>
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
