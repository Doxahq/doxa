import { assetUrl as assetPath, type AssetRef } from "@doxahq/site-config";

import { withBasePath } from "@/src/lib/base-path";

/** The URL of a site asset, such as the logo, on the requesting site. */
export function assetUrl(ref: AssetRef): string {
  return withBasePath(assetPath(ref));
}
