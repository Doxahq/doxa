// Local development only. `pnpm dev` runs this file on 127.0.0.1:8793, and no
// deploy script uses it. It stands in for the dispatcher, which `pnpm dev` does
// not run: the Vite renderer forwards `/__doxa/chat` here. It uses the real
// route with the production bindings to `DocsChatApi` and `RuntimeSourceApi`.
// It resolves the host over the local API's HTTP route, as the local docs
// runtime does, because the API's `InternalApi` does not connect across local
// Wrangler processes.
import { docsDomainResolutionSchema, type DocsDomainResolution } from "@doxahq/contracts";
import { z } from "zod";

import { handleDocsChatRequest, isDocsChatRequest, type DocsChatRouteEnv } from "../src/chat-route";
import type { DocsRuntimeRpc } from "../src/worker-exports";

const DEV_HOST_HEADER = "x-doxa-dev-host";

const hostResponseSchema = z.object({ site: docsDomainResolutionSchema });

interface ChatGatewayEnv extends DocsChatRouteEnv {
  API_BASE_URL: string;
  DOCS_RUNTIME: Pick<DocsRuntimeRpc, "request">;
}

async function resolveLocalHost(env: ChatGatewayEnv, hostname: string): Promise<DocsDomainResolution | null> {
  const response = await fetch(`${env.API_BASE_URL}/internal/docs-hosts/${encodeURIComponent(hostname)}`);
  if (!response.ok) return null;
  const parsed = hostResponseSchema.safeParse(await response.json());
  return parsed.success ? parsed.data.site : null;
}

export default {
  async fetch(request: Request, env: ChatGatewayEnv): Promise<Response> {
    const host = request.headers.get(DEV_HOST_HEADER);
    if (!host) return new Response(null, { status: 404 });
    const { pathname, search } = new URL(request.url);
    const site = new Request(`http://${host}${pathname}${search}`, request);
    if (!isDocsChatRequest(site)) return new Response(null, { status: 404 });

    return handleDocsChatRequest(site, {
      resolveHost: (hostname) => resolveLocalHost(env, hostname),
      runtime: env.DOCS_RUNTIME,
      env,
    });
  },
};
