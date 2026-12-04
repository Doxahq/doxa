import {
  DOCS_HEALTH_HEADER,
  DOCS_HEALTH_PATH,
  DOCS_HEALTH_VALUE,
} from "@doxahq/contracts/docs-public-url";

export function getRendererHealthResponse(request: Request): Response | null {
  if (new URL(request.url).pathname !== DOCS_HEALTH_PATH) return null;

  return new Response(null, {
    status: 204,
    headers: {
      "cache-control": "no-store",
      [DOCS_HEALTH_HEADER]: DOCS_HEALTH_VALUE,
    },
  });
}
