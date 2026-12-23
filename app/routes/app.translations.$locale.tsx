import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import TranslationWorkspace from "../components/TranslationWorkspace";
import {
  translationWorkspaceAction,
  translationWorkspaceLoader,
} from "../utils/translation-workspace.server";

export const loader = (args: LoaderFunctionArgs) =>
  translationWorkspaceLoader(args);

export const action = (args: ActionFunctionArgs) =>
  translationWorkspaceAction(args);

export default function TranslationLanguagePage() {
  const data = useLoaderData<typeof loader>();
  return <TranslationWorkspace {...data} />;
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
