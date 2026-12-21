import type { HeadersFunction } from "react-router";
import { useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import ContentManager from "../components/ContentManager";
import {
  contentAction,
  contentLoader,
} from "../utils/content-route.server";

export const loader = (args: Parameters<typeof contentLoader>[0]) =>
  contentLoader(args, "video_tutorial");

export const action = (args: Parameters<typeof contentAction>[0]) =>
  contentAction(args, "video_tutorial");

export default function VideoTutorialsPage() {
  const { config: pageConfig, entries, products, categories, tabCounts, contentLanguages, selectedLanguage, translationError } = useLoaderData<typeof loader>();
  return (
    <ContentManager config={pageConfig} contentKey="video_tutorial" entries={entries} products={products} categories={categories} tabCounts={tabCounts} contentLanguages={contentLanguages} selectedLanguage={selectedLanguage} translationError={translationError} />
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
