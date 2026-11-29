import { hashSiteConfig, toClientSiteConfig } from "@doxahq/site-config";
import { createServerFn } from "@tanstack/react-start";
import { getRequestUrl } from "@tanstack/react-start/server";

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
      // The host that the site resolved from, as in runtime-source-selection.ts.
      head: siteHead(config, getRequestUrl({ xForwardedHost: false }).origin),
      delivery: requestContext.delivery ?? null,
    };
  }
);
