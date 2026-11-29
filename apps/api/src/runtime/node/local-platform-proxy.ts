import { tmpdir } from "node:os";
import { join } from "node:path";

import type { GetPlatformProxyOptions, PlatformProxy } from "wrangler";

/**
 * Development only: Wrangler's platform proxy, for the local R2 state and the
 * `.dev.vars` of the API config. Wrangler is a dev dependency, left out of the
 * production bundle.
 *
 * The proxy registers its worker in Wrangler's dev registry under the config's
 * name, `doxa-api`. That entry replaces the one of the API edge (`wrangler dev`,
 * also `doxa-api`), and then a local Worker that binds to an entrypoint of
 * `doxa-api` (such as `DocsChatApi`) reaches this proxy, which has none. So the
 * proxy registers in a registry of its own.
 */
export async function openLocalPlatformProxy<Env extends Record<string, unknown>>(
  options: GetPlatformProxyOptions,
): Promise<PlatformProxy<Env>> {
  process.env.WRANGLER_REGISTRY_PATH = join(tmpdir(), "doxa-api-origin-registry");
  const { getPlatformProxy } = await import("wrangler");
  return getPlatformProxy<Env>(options);
}
