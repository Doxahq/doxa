import type { DocsImportPreview } from "@doxahq/contracts/docs-import-preview";
import type { PublicDocsRouteDataV1 } from "@doxahq/contracts/docs-prerender";
import type { ResolvedSiteConfig } from "@doxahq/site-config";

import type { DoxaDocsRuntimeSource } from "./runtime-source";
import type { RuntimeSourceMode } from "./runtime-source-selection";

export interface DocsPreparedRoute {
  pathname: string;
  data: PublicDocsRouteDataV1;
}

export interface DocsDeliveryCapability {
  mode: "public-production";
  renderId: string;
  schemaVersion: 1;
}

export interface DocsRequestContext {
  /** Set only for a site on a subpath. Read it with `readBasePath`. */
  basePath?: string;
  siteConfig?: ResolvedSiteConfig;
  delivery?: DocsDeliveryCapability;
  /** Set only on the preview of an unclaimed public import. */
  importPreview?: DocsImportPreview;
  preparedRoute?: DocsPreparedRoute;
  runtimeSource?: DoxaDocsRuntimeSource;
  runtimeSourceMode?: RuntimeSourceMode;
}

declare module "@tanstack/react-start" {
  interface Register {
    server: {
      requestContext: DocsRequestContext;
    };
  }
}
