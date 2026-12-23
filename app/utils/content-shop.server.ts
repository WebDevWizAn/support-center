import { unauthenticated } from "../shopify.server";
import { hasInstalledShop } from "./installed-shops.server";
import { CONTENT_SHOP, DEV_CONTENT_SHOP } from "./sites.shared";

export async function resolveContentShop(): Promise<string> {
  if (await hasInstalledShop(CONTENT_SHOP)) {
    return CONTENT_SHOP;
  }
  if (await hasInstalledShop(DEV_CONTENT_SHOP)) {
    return DEV_CONTENT_SHOP;
  }
  return CONTENT_SHOP;
}

export async function getContentShopAdmin() {
  const shop = await resolveContentShop();
  return unauthenticated.admin(shop);
}

export async function getShopAdmin(shop: string) {
  return unauthenticated.admin(shop);
}
