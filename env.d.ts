/// <reference types="vite/client" />
/// <reference types="@react-router/node" />

declare module "react-dom/server.browser" {
  export * from "react-dom/server";
}

declare module "react-dom/server.node" {
  export * from "react-dom/server";
}
