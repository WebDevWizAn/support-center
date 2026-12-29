import { useEffect, useState } from "react";
import { useI18n } from "../i18n/use-i18n";
import {
  CUSTOM_INSTALL_LINK_PAGE,
  parseCustomInstallLink,
} from "../utils/sites.shared";

export const INSTALL_APP_MODAL_ID = "install-app-modal";
const STORAGE_KEY = "support-center:custom-install-link";

type FieldElement = HTMLElement & { value?: string };

export default function InstallAppModal({
  siteName,
  clientId,
  onOpen,
}: {
  siteName: string;
  clientId: string;
  onOpen: () => void;
}) {
  const { t } = useI18n();
  const [value, setValue] = useState("");
  const link = parseCustomInstallLink(value, clientId);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY) ?? "";
      if (parseCustomInstallLink(saved, clientId).status === "valid") {
        setValue(saved);
      } else {
        window.localStorage.removeItem(STORAGE_KEY);
      }
    } catch {
      // Storage can be unavailable inside the embedded iframe.
    }
  }, [clientId]);

  const update = (next: string) => {
    setValue(next);
    const parsed = parseCustomInstallLink(next, clientId);
    if (parsed.status !== "valid") return;
    try {
      window.localStorage.setItem(STORAGE_KEY, parsed.url);
    } catch {
      // Storage can be unavailable inside the embedded iframe.
    }
  };

  const error =
    link.status === "invalid"
      ? t("sites.installLinkInvalid")
      : link.status === "expired"
        ? t("sites.installLinkExpired")
        : undefined;

  return (
    <s-modal
      id={INSTALL_APP_MODAL_ID}
      heading={t("sites.installAppHeading", { site: siteName })}
    >
      <s-stack gap="base">
        <s-paragraph>{t("sites.installLinkIntro", { site: siteName })}</s-paragraph>
        <s-link href={CUSTOM_INSTALL_LINK_PAGE} target="_blank">
          {t("sites.installLinkManage")}
        </s-link>
        <s-url-field
          label={t("sites.installLinkLabel")}
          placeholder="https://admin.shopify.com/oauth/install_custom_app?..."
          value={value}
          error={error}
          details={
            link.status === "valid"
              ? t("sites.installLinkValid", {
                  time: new Date(link.expiresAt).toLocaleString(),
                })
              : undefined
          }
          onInput={(event) => {
            update((event.currentTarget as FieldElement).value ?? "");
          }}
          onChange={(event) => {
            update((event.currentTarget as FieldElement).value ?? "");
          }}
        ></s-url-field>
      </s-stack>
      <s-button
        slot="primary-action"
        variant="primary"
        disabled={link.status !== "valid"}
        href={link.status === "valid" ? link.url : undefined}
        target="_blank"
        onClick={() => {
          if (link.status === "valid") onOpen();
        }}
      >
        {t("sites.installLinkOpen")}
      </s-button>
      <s-button
        slot="secondary-actions"
        variant="secondary"
        commandFor={INSTALL_APP_MODAL_ID}
        command="--hide"
      >
        {t("contentManager.cancel")}
      </s-button>
    </s-modal>
  );
}
