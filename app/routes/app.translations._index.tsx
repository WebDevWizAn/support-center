import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useLoaderData, useNavigate, useSearchParams } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { translationOverviewLoader } from "../utils/translation-workspace.server";
import { useI18n } from "../i18n/use-i18n";
import "../components/TranslationWorkspace.css";

export const loader = (args: LoaderFunctionArgs) => translationOverviewLoader(args);

export default function TranslationsIndexPage() {
  const { defaultLanguage, languages } = useLoaderData<typeof loader>();
  const { t } = useI18n();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const carry = searchParams.toString();
  const languageHref = (code: string, type?: string) => {
    const params = new URLSearchParams(carry);
    if (type) params.set("type", type);
    const search = params.toString();
    return `/app/translations/${code}${search ? `?${search}` : ""}`;
  };

  return (
    <s-page heading={t("nav.translations")} inlineSize="large">
      <s-link slot="breadcrumb-actions" href="/app">
        {t("productAdmin.title")}
      </s-link>
      <s-section heading={t("translations.overviewHeading")}>
        <s-stack gap="base">
          <s-paragraph>
            {t("translations.overviewIntro", { language: defaultLanguage })}
          </s-paragraph>
          <div className="translation-language-grid">
            {languages.map((language) => (
              <div className="translation-language-card" key={language.code}>
                <s-box
                  padding="base"
                  background="subdued"
                  border="base"
                  borderRadius="base"
                >
                  <s-stack gap="small">
                    <s-heading>{language.label}</s-heading>
                    <s-badge tone={language.available ? "success" : "warning"}>
                      {language.available
                        ? t("translations.languageEnabled")
                        : t("translations.languageMissing")}
                    </s-badge>
                    <s-text>
                      {t("translations.progress", {
                        translated: language.translated,
                        total: language.total,
                      })}
                    </s-text>
                    {language.outdated > 0 ? (
                      <s-text color="subdued">
                        {t("translations.outdatedCount", { count: language.outdated })}
                      </s-text>
                    ) : null}
                    <s-button
                      variant="primary"
                      disabled={!language.available}
                      onClick={() => navigate(languageHref(language.code))}
                    >
                      {t("translations.openLanguage")}
                    </s-button>
                  </s-stack>
                </s-box>
              </div>
            ))}
          </div>
        </s-stack>
      </s-section>
      <s-query-container>
        <s-grid
          gridTemplateColumns="@container (inline-size > 720px) 1fr 1fr, 1fr"
          gap="base"
        >
          {languages.map((language) => (
            <s-box
              key={`${language.code}-resources`}
              padding="base"
              background="base"
              border="base"
              borderRadius="base"
            >
              <s-stack gap="base">
                <s-heading>
                  {t("translations.resourceHeading", { language: language.label })}
                </s-heading>
                <s-table>
                  <s-table-header-row>
                    <s-table-header listSlot="primary">
                      {t("translations.columnResource")}
                    </s-table-header>
                    <s-table-header format="numeric">
                      {t("translations.columnTranslated")}
                    </s-table-header>
                    <s-table-header format="numeric">
                      {t("translations.columnOutdated")}
                    </s-table-header>
                    <s-table-header format="numeric">
                      {t("translations.columnTotal")}
                    </s-table-header>
                  </s-table-header-row>
                  <s-table-body>
                    {language.resources.map((resource) => (
                      <s-table-row key={`${language.code}-${resource.key}`}>
                        <s-table-cell>
                          <s-link href={languageHref(language.code, resource.key)}>
                            {resource.heading}
                          </s-link>
                        </s-table-cell>
                        <s-table-cell>{String(resource.translated)}</s-table-cell>
                        <s-table-cell>{String(resource.outdated)}</s-table-cell>
                        <s-table-cell>{String(resource.total)}</s-table-cell>
                      </s-table-row>
                    ))}
                  </s-table-body>
                </s-table>
              </s-stack>
            </s-box>
          ))}
        </s-grid>
      </s-query-container>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
