import { authenticate } from "../shopify.server";
import { isContentShop } from "./sites.shared";

export async function authenticateContentShop(request: Request) {
  const auth = await authenticate.admin(request);
  if (!isContentShop(auth.session.shop)) {
    throw auth.redirect("/app");
  }
  return auth;
}

export function rejectReplicaWrite(
  shop: string,
  redirectToApp: (url: string) => Response,
): void {
  if (!isContentShop(shop)) {
    throw redirectToApp("/app");
  }
}
