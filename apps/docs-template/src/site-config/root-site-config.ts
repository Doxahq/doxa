import { hashSiteConfig, toClientSiteConfig } from "@doxahq/site-config";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";

import { requestSiteUrl } from "@/src/lib/request-site-url";

import type { DocsRequestContext } from "../runtime/request-context";
import { createConfiguredRuntimeSource } from "../runtime/runtime-source-selection";
import { loadSiteConfig } from "./load-site-config";
import { siteHead } from "./site-head";

export const loadRootSiteConfig = createServerFn({ method: "GET" }).handler(
  async ({ context }) => {
    const requestContext: DocsRequestContext = context ?? {};
    const config =
      requestContext.siteConfig ??
      (await loadSiteConfig(
        requestContext.runtimeSource ?? (await createConfiguredRuntimeSource())
      ));
    const client = toClientSiteConfig(config);
    return {
      config: client,
      // The hash reaches the page, so it covers only what the page receives:
      // a hash of the owner's private chat settings could be guessed offline.
      configHash: await hashSiteConfig({ ...config, features: client.features }),
      head: siteHead(config, requestSiteUrl(getRequest(), requestContext)),
      delivery: requestContext.delivery ?? null,
      // Absent on every other host, so its page data keeps its shape.
      ...(requestContext.importPreview
        ? { importPreview: requestContext.importPreview }
        : {}),
    };
  }
);
