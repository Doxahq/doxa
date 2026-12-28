import type { DocsImportTool } from "@doxahq/contracts/docs-import";

import { apiParam, apiParams, groupTitle, type FieldLocation } from "../blocks/api-fields";
import type { PageConverter } from "../blocks/page-converter";
import { component, paragraph, text, type MdNode } from "../markdown/nodes";
import { WEBHOOK_METHOD, type ApiAuth, type ApiOperation } from "./spec";
import type { SchemaField } from "./schema";

const DEFAULT_BASE_URL = "https://api.example.com";
const MAX_EXAMPLE_CHARACTERS = 20_000;

/** The endpoint block of an operation, in the form that generated Doxa pages use. */
export function renderOperation(operation: ApiOperation, parse: (source: string) => MdNode[], page: PageConverter): MdNode[] {
  const describe = (source: string | undefined): MdNode[] => (source ? page.convertFlow(parse(source)) : []);
  const group = (location: FieldLocation, fields: readonly SchemaField[], detail?: string): MdNode[] => {
    if (fields.length === 0) return [];
    return [apiParams(groupTitle(location), fields.map((field) => apiParam({ ...field, location, description: describe(field.description) })), detail)];
  };
  const at = (location: string) => operation.parameters.filter((parameter) => parameter.location === location);
  const success = operation.responses.find((response) => /^2/.test(response.status) && response.fields?.length);
  const isWebhook = operation.method === WEBHOOK_METHOD;
  const children = [
    ...(isWebhook ? payloadExample(operation) : requestExamples(operation)),
    ...operation.responses.flatMap((response): MdNode[] => {
      const { example, status, contentType = "application/json" } = response;
      if (!example || example.length > MAX_EXAMPLE_CHARACTERS) return [];
      return [component("ApiResponseExample", { status, contentType }, [{ type: "code", lang: /json/.test(contentType) ? "json" : "text", value: example }])];
    }).slice(0, 20),
    ...(operation.auth ? [authentication(operation.auth, describe, page.site.plan.tool)] : []),
    ...group("path", at("path")),
    ...group("query", at("query")),
    ...group("header", at("header")),
    ...group("cookie", at("cookie")),
    ...group("body", operation.body?.fields ?? [], operation.body?.contentType),
    ...group("response", success?.fields ?? [], success?.contentType),
    ...(isWebhook && !success ? webhookAnswers(operation, describe) : []),
  ];
  return [component("ApiEndpoint", { method: operation.method, path: operation.path, baseUrl: playgroundUrl(operation.baseUrl) }, children)];
}

function authentication(auth: ApiAuth, describe: (source: string | undefined) => MdNode[], tool: DocsImportTool): MdNode {
  const description = auth.description ?? DEFAULT_AUTH_TEXT[tool][auth.type];
  return apiParams("Authentication", [apiParam({ name: auth.name, type: auth.type, location: auth.location, required: true, description: describe(description) })]);
}

/**
 * The text that each tool shows for a security scheme without a description
 * of its own, so the page reads as on the old site. Mintlify shows text only
 * for bearer and basic schemes.
 */
const DEFAULT_AUTH_TEXT: Readonly<Record<DocsImportTool, Readonly<Record<string, string>>>> = {
  gitbook: {
    bearer: "Provide a bearer access token.",
    apiKey: "Provide the API key issued for this service.",
    basic: "Provide HTTP Basic credentials.",
    oauth2: "Provide a valid OAuth 2 access token.",
  },
  mintlify: {
    bearer: "Bearer authentication header of the form `Bearer <token>`, where `<token>` is your auth token.",
    basic: "Basic authentication header of the form `Basic <encoded-value>`, where `<encoded-value>` is the base64-encoded string `username:password`.",
  },
};

/** The request examples. Without a summary, the panel shows the name of the client, as the old site does. */
function requestExamples(operation: ApiOperation): MdNode[] {
  const samples = operation.samples.length > 0 ? operation.samples : [{ lang: "bash", label: "cURL", source: curl(operation) }];
  return samples.map((sample) =>
    component("ApiRequestExample", { client: sample.label, lang: sample.lang, label: operation.title ?? sample.label }, [{ type: "code", lang: sample.lang.replace(/[^\w+#-]/g, ""), value: sample.source }]),
  );
}

/** A webhook has no request to send: its example is the body that the API sends. */
function payloadExample({ body }: ApiOperation): MdNode[] {
  if (!body?.example || body.example.length > MAX_EXAMPLE_CHARACTERS) return [];
  const lang = /json/.test(body.contentType) ? "json" : "text";
  return [component("ApiRequestExample", { client: "Example", lang, label: "Example" }, [{ type: "code", lang, value: body.example }])];
}

/** What the receiver of a webhook answers, when the spec names only the status and its text. */
function webhookAnswers(operation: ApiOperation, describe: (source: string | undefined) => MdNode[]): MdNode[] {
  const answers = operation.responses.filter((response) => response.description).slice(0, 20);
  if (answers.length === 0) return [];
  return [apiParams(groupTitle("response"), answers.flatMap((response) => [paragraph([{ type: "inlineCode", value: response.status }]), ...describe(response.description)]))];
}

function curl(operation: ApiOperation): string {
  const query = operation.parameters.filter((parameter) => parameter.location === "query" && parameter.required);
  const search = query.map(({ name, example }) => `${encodeURIComponent(name)}=${encodeURIComponent(example ?? `{${name}}`).replace(/%7B|%7D/g, decodeURIComponent)}`).join("&");
  const lines = [`curl --request ${operation.method}`, `--url '${operation.baseUrl ?? DEFAULT_BASE_URL}${operation.path}${search ? `?${search}` : ""}'`];
  const { auth, body } = operation;
  if (auth?.location === "header") lines.push(`--header '${auth.name}: ${auth.type === "basic" ? "Basic <credentials>" : auth.type === "apiKey" ? "<api-key>" : "Bearer <token>"}'`);
  if (body) lines.push(`--header 'Content-Type: ${body.contentType}'`);
  if (body?.example && body.example.length <= MAX_EXAMPLE_CHARACTERS) lines.push(`--data '${body.example.replace(/'/g, "'\\''")}'`);
  return lines.join(" \\\n  ");
}

/** The playground may only call a public `https` server. */
export function playgroundUrl(value: string | undefined): string | undefined {
  if (!value || /[{}]/.test(value)) return undefined;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    const isLocal = !host.includes(".") || /^[\d.]+$|:|\.(?:localhost|local|internal|lan|home|corp|test|invalid)$/.test(host);
    return url.protocol === "https:" && !url.username && !isLocal ? value : undefined;
  } catch {
    return undefined;
  }
}

/** The text of an operation, for a page that has none of its own. */
export function operationProse(operation: ApiOperation): MdNode[] {
  return operation.isDeprecated ? [component("Note", { title: "Deprecated", type: "warning" }, [{ type: "paragraph", children: [text("This endpoint is deprecated.")] }])] : [];
}
