import { useState } from "react";
import type { LoaderFunctionArgs } from "react-router";
import { Form, redirect, useLoaderData } from "react-router";

import { login } from "../../shopify.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);

  if (url.searchParams.get("shop")) {
    throw redirect(`/app?${url.searchParams.toString()}`);
  }

  return { showForm: Boolean(login) };
};

export default function App() {
  const { showForm } = useLoaderData<typeof loader>();
  const [shop, setShop] = useState("");

  return (
    <s-page heading="帮助中心" inlineSize="small">
      <s-section>
        <s-stack gap="base">
          <s-paragraph>
            管理店铺前台的常见问题、教程、手册和固件。
          </s-paragraph>
          {showForm ? (
            <Form method="post" action="/auth/login">
              <s-stack gap="base">
                <s-text-field
                  name="shop"
                  label="店铺域名"
                  details="example.myshopify.com"
                  value={shop}
                  autocomplete="on"
                  onInput={(event) => {
                    const target = event.currentTarget as HTMLElement & {
                      value?: string;
                    };
                    setShop(target.value ?? "");
                  }}
                />
                <s-button variant="primary" type="submit">
                  登录
                </s-button>
              </s-stack>
            </Form>
          ) : null}
          <s-unordered-list>
            <s-list-item>发布帮助内容，并展示在店铺页面上。</s-list-item>
            <s-list-item>按产品筛选文章、视频和下载。</s-list-item>
            <s-list-item>草稿在发布前不会展示给顾客。</s-list-item>
          </s-unordered-list>
        </s-stack>
      </s-section>
    </s-page>
  );
}
