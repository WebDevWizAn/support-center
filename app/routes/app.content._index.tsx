import type { LoaderFunctionArgs } from "react-router";
import { redirect } from "react-router";
import {
  CONTENT_TAB_KEYS,
  getContentTypeConfig,
} from "../models/content-types";

export function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  if (!url.searchParams.get("product")) {
    throw redirect("/app");
  }

  const firstTab = getContentTypeConfig(CONTENT_TAB_KEYS[0]);
  throw redirect(`${firstTab?.routePath ?? "/app/content/videos"}${url.search}`);
}
