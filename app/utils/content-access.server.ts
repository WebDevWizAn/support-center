import { redirect } from "react-router";
import { authenticate } from "../shopify.server";
import { isContentShop } from "./sites.shared";

export async function authenticateContentShop(request: Request) {
  const auth = await authenticate.admin(request);
  if (!isContentShop(auth.session.shop)) {
    throw redirect("/app");
  }
  return auth;
}

export function rejectReplicaWrite(shop: string): void {
  if (!isContentShop(shop)) {
    throw redirect("/app");
  }
}
