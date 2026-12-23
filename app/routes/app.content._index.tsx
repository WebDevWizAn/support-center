import type { LoaderFunctionArgs } from "react-router";
import { redirect } from "react-router";
import { authenticate } from "../shopify.server";
import {
  CONTENT_TAB_KEYS,
  getContentTypeConfig,
} from "../models/content-types";
import { isContentShop } from "../utils/sites.shared";

export async function loader({ request }: LoaderFunctionArgs) {
  const { session } = await authenticate.admin(request);
  if (!isContentShop(session.shop)) {
    throw redirect("/app");
  }

  const url = new URL(request.url);
  if (!url.searchParams.get("product")) {
    throw redirect("/app");
  }

  const firstTab = getContentTypeConfig(CONTENT_TAB_KEYS[0]);
  throw redirect(`${firstTab?.routePath ?? "/app/content/videos"}${url.search}`);
}
