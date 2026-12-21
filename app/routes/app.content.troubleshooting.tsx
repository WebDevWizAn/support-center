import type { HeadersFunction } from "react-router";
import { useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import ContentManager from "../components/ContentManager";
import {
  contentAction,
  contentLoader,
} from "../utils/content-route.server";

export const loader = (args: Parameters<typeof contentLoader>[0]) =>
  contentLoader(args, "troubleshooting");

export const action = (args: Parameters<typeof contentAction>[0]) =>
  contentAction(args, "troubleshooting");

export default function TroubleshootingPage() {
  const { config: pageConfig, entries, products, categories, tabCounts, contentLanguages, selectedLanguage, translationError } = useLoaderData<typeof loader>();
  return (
    <ContentManager config={pageConfig} contentKey="troubleshooting" entries={entries} products={products} categories={categories} tabCounts={tabCounts} contentLanguages={contentLanguages} selectedLanguage={selectedLanguage} translationError={translationError} />
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
