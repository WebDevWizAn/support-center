import type { LoaderFunctionArgs } from "react-router";
import { redirect } from "react-router";

export function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  if (!url.searchParams.get("product")) {
    throw redirect("/app");
  }

  throw redirect(`/app/content/faq${url.search}`);
}
