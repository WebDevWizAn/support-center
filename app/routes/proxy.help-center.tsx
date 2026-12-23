import type { LoaderFunctionArgs } from "react-router";
import { authenticate, unauthenticated } from "../shopify.server";
import { resolveContentShop } from "../utils/content-shop.server";
import { buildHelpCenterStorefrontPayload } from "../utils/help-center-payload.server";
import {
  isContentShop,
  siteLanguageForShop,
} from "../utils/sites.shared";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  await authenticate.public.appProxy(request);

  const url = new URL(request.url);
  const shop = url.searchParams.get("shop") ?? "";
  const language = siteLanguageForShop(shop);

  try {
    const contentShop = await resolveContentShop();
    const { admin } = await unauthenticated.admin(contentShop);
    const payload = await buildHelpCenterStorefrontPayload(admin, language, {
      rewriteProductUrls: !isContentShop(shop),
    });

    return Response.json(payload, {
      headers: {
        "Cache-Control": "public, max-age=30",
      },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "help_center_payload_failed";
    return Response.json(
      { error: message, products: [], entries: [] },
      { status: 503 },
    );
  }
};
