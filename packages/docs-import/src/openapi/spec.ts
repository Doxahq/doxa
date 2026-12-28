import { parse as parseYaml } from "yaml";

import { dirname, joinPath, type Repository } from "../repository";
import type { OperationReference } from "../site-plan";
import { isRecord, readString } from "../text";
import { exampleOf, schemaFields, type SchemaField, type SchemaScope } from "./schema";

const MAX_JSON_CHARACTERS = 20_000_000;
const MAX_YAML_CHARACTERS = 4_000_000;
const HTTP_METHODS = ["get", "post", "put", "patch", "delete", "head", "options"] as const;

/**
 * The method of an operation in `webhooks` (OpenAPI 3.1): the API sends the
 * request, so the page has no server and no "Try it". Mintlify writes
 * `openapi: "WEBHOOK /plant/webhook"`.
 */
export const WEBHOOK_METHOD = "WEBHOOK";
/** The methods that a Mintlify operation line can name. */
export const OPERATION_METHODS = "GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|WEBHOOK";

/** A part of a spec, with the file that its `$ref`s start from. */
export interface Located {
  value: Record<string, unknown>;
  file: string;
}

export interface ApiParameter extends SchemaField {
  location: "path" | "query" | "header" | "cookie";
}

export interface ApiBody {
  contentType: string;
  fields: SchemaField[];
  example: string | null;
}

export interface ApiResponse extends Partial<ApiBody> {
  status: string;
  description?: string;
}

export interface ApiAuth {
  name: string;
  type: string;
  location: "header" | "query" | "cookie";
  description?: string;
}

export interface ApiOperation {
  method: string;
  path: string;
  title?: string;
  description?: string;
  tag?: string;
  baseUrl?: string;
  isDeprecated: boolean;
  auth?: ApiAuth;
  parameters: ApiParameter[];
  body?: ApiBody;
  responses: ApiResponse[];
  samples: { lang: string; label: string; source: string }[];
}

/** The OpenAPI and Swagger files of the repository. A file is read once, when a page needs it. */
export class SpecRegistry implements SchemaScope {
  private readonly documents = new Map<string, Record<string, unknown> | null>();
  private specFiles: string[] | null = null;
  private readonly repository: Repository;
  private readonly preferred: readonly string[];
  private readonly docsPath: string;

  /** `preferred` are the specs that the site config names: they come first in a search. */
  constructor(repository: Repository, docsPath: string, preferred: readonly string[]) {
    this.repository = repository;
    this.docsPath = docsPath;
    this.preferred = preferred;
  }

  find(reference: OperationReference): ApiOperation | null {
    for (const file of reference.spec ? [reference.spec] : this.allSpecs()) {
      const operation = this.read(file, reference.method, reference.path);
      if (operation) return operation;
    }
    return null;
  }

  /** Each method and path of one spec, in its order, with what names the page: first the paths, then the webhooks. */
  list(file: string): { method: string; path: string; title?: string; tag?: string; isHidden: boolean; href?: string }[] {
    const document = this.document(file);
    const groups = [
      { entries: isRecord(document?.paths) ? document.paths : {}, isWebhook: false },
      { entries: isRecord(document?.webhooks) ? document.webhooks : {}, isWebhook: true },
    ];
    return groups.flatMap(({ entries, isWebhook }) => Object.entries(entries).flatMap(([path, value]) => {
      const item = this.located(value, file)?.value;
      if (!item) return [];
      return (isWebhook ? [webhookMethod(item)].flatMap((method) => method ?? []) : HTTP_METHODS).flatMap((method) => {
        const operation = item[method];
        if (!isRecord(operation)) return [];
        const mint = isRecord(operation["x-mint"]) ? operation["x-mint"] : {};
        const title = readString(operation.summary);
        const tag = Array.isArray(operation.tags) ? readString(operation.tags[0]) : undefined;
        const href = readString(mint.href);
        return [{
          method: isWebhook ? WEBHOOK_METHOD : method.toUpperCase(),
          path,
          ...(title ? { title } : {}),
          ...(tag ? { tag } : {}),
          ...(href ? { href } : {}),
          isHidden: operation["x-hidden"] === true || operation["x-excluded"] === true,
        }];
      });
    }));
  }

  isSpec(file: string): boolean {
    const document = this.document(file);
    return document !== null && (document.openapi !== undefined || document.swagger !== undefined);
  }

  /** Follows a `$ref`, in the same file or in another file of the repository. */
  resolve(value: unknown, file: string): Located | null {
    return this.located(value, file);
  }

  private located(value: unknown, file: string): Located | null {
    let current: unknown = value;
    let currentFile = file;
    for (let hops = 0; hops < 10; hops += 1) {
      if (!isRecord(current)) return null;
      const reference = current.$ref;
      if (typeof reference !== "string") return { value: current, file: currentFile };
      const [target = "", pointer = ""] = reference.split("#", 2);
      if (/^https?:/i.test(target)) return null;
      const targetFile = target ? joinPath(dirname(currentFile), target) : currentFile;
      if (targetFile === null) return null;
      currentFile = targetFile;
      current = this.document(targetFile);
      for (const key of pointer.split("/").slice(1)) {
        const name = decodeKey(key);
        current = (isRecord(current) || Array.isArray(current)) && Object.hasOwn(current, name) ? (current as Record<string, unknown>)[name] : undefined;
      }
    }
    return null;
  }

  private allSpecs(): string[] {
    this.specFiles ??= [
      ...this.preferred,
      ...[...this.repository.files]
        .filter(([path, source]) => /\.(?:json|ya?ml)$/i.test(path) && !this.preferred.includes(path) && looksLikeSpec(source))
        .map(([path]) => path)
        .sort((a, b) => Number(b.startsWith(this.docsPath)) - Number(a.startsWith(this.docsPath)) || a.length - b.length),
    ].slice(0, 50);
    return this.specFiles;
  }

  private document(file: string): Record<string, unknown> | null {
    const known = this.documents.get(file);
    if (known !== undefined) return known;
    const source = this.repository.files.get(file);
    let document: Record<string, unknown> | null = null;
    try {
      const isJson = /\.json$/i.test(file);
      if (source && source.length <= (isJson ? MAX_JSON_CHARACTERS : MAX_YAML_CHARACTERS)) {
        const value: unknown = isJson ? JSON.parse(source) : parseYaml(source, { uniqueKeys: false, logLevel: "silent" });
        document = isRecord(value) ? value : null;
      }
    } catch {
      document = null;
    }
    this.documents.set(file, document);
    return document;
  }

  private read(file: string, method: string, path: string): ApiOperation | null {
    const document = this.document(file);
    const isWebhook = method.toUpperCase() === WEBHOOK_METHOD;
    const entries = document ? (isWebhook ? document.webhooks : document.paths) : undefined;
    if (!document || !isRecord(entries)) return null;
    const keys = Object.keys(entries);
    const key = keys.find((candidate) => candidate === path) ?? keys.find((candidate) => samePath(candidate, path));
    const item = key === undefined ? null : this.located(entries[key], file);
    const itemMethod = item && isWebhook ? webhookMethod(item.value) : method.toLowerCase();
    const operation = item && itemMethod ? this.located(item.value[itemMethod], item.file) : null;
    if (!item || !operation || key === undefined) return null;

    const { value } = operation;
    const parameters = [...asArray(item.value.parameters), ...asArray(value.parameters)].flatMap((entry) => this.located(entry, operation.file) ?? []);
    const title = readString(value.summary);
    const description = readString(value.description);
    const tag = readString(asArray(value.tags)[0]);
    const baseUrl = isWebhook ? undefined : this.baseUrl(document, item.value, value);
    const auth = this.auth(document, value, file);
    const body = this.body(value, parameters, operation.file);
    return {
      method: method.toUpperCase(),
      path: key,
      ...(title ? { title } : {}),
      ...(description ? { description } : {}),
      ...(tag ? { tag } : {}),
      ...(baseUrl ? { baseUrl } : {}),
      isDeprecated: value.deprecated === true,
      ...(auth ? { auth } : {}),
      parameters: this.parameters(parameters),
      ...(body ? { body } : {}),
      responses: this.responses(value, operation.file),
      samples: readSamples(value),
    };
  }

  private parameters(entries: readonly Located[]): ApiParameter[] {
    const byKey = new Map<string, ApiParameter>();
    for (const { value, file } of entries.slice(0, 200)) {
      const name = readString(value.name);
      const location = value.in;
      if (!name || (location !== "path" && location !== "query" && location !== "header" && location !== "cookie")) continue;
      // Swagger 2 writes the type on the parameter itself.
      const schema = this.located(value.schema ?? { type: value.type, format: value.format, enum: value.enum, items: value.items, default: value.default }, file);
      const [field] = schemaFields({ value: { type: "object", properties: { value: schema?.value ?? {} } }, file: schema?.file ?? file }, this, 1);
      const description = readString(value.description) ?? field?.description;
      const example = value.example ?? field?.example;
      byKey.set(`${location} ${name}`, {
        name,
        type: field?.type ?? "string",
        required: value.required === true || location === "path",
        location,
        ...(description ? { description } : {}),
        ...(field?.enumValues ? { enumValues: field.enumValues } : {}),
        ...(field?.defaultValue !== undefined ? { defaultValue: field.defaultValue } : {}),
        ...(example !== undefined && typeof example !== "object" ? { example: String(example) } : {}),
      });
    }
    return [...byKey.values()];
  }

  private body(operation: Record<string, unknown>, parameters: readonly Located[], file: string): ApiBody | undefined {
    const request = this.located(operation.requestBody, file);
    if (request) return this.content(request);
    const swaggerBody = parameters.find(({ value }) => value.in === "body");
    if (swaggerBody) return this.schemaBody("application/json", swaggerBody.value.schema, swaggerBody.file, undefined);
    const form = parameters.filter(({ value }) => value.in === "formData");
    if (form.length === 0) return undefined;
    const properties = Object.fromEntries(form.map(({ value }) => [String(value.name), value]));
    const required = form.filter(({ value }) => value.required === true).map(({ value }) => value.name);
    return this.schemaBody("multipart/form-data", { type: "object", properties, required }, file, undefined);
  }

  private content(holder: Located): ApiBody | undefined {
    const content = isRecord(holder.value.content) ? holder.value.content : {};
    const types = Object.keys(content);
    const contentType = types.find((type) => /json/i.test(type)) ?? types[0];
    const media = contentType === undefined ? null : this.located(content[contentType], holder.file);
    if (!contentType || !media) return undefined;
    const examples = isRecord(media.value.examples) ? Object.values(media.value.examples) : [];
    const named = this.located(examples[0], media.file)?.value.value;
    return this.schemaBody(contentType, media.value.schema, media.file, media.value.example ?? named);
  }

  private schemaBody(contentType: string, schema: unknown, file: string, example: unknown): ApiBody {
    const located = this.located(schema, file);
    const value = example ?? (located ? exampleOf(located, this) : undefined);
    return {
      contentType,
      fields: located ? schemaFields(located, this) : [],
      example: value === undefined ? null : typeof value === "string" ? value : JSON.stringify(value, null, 2),
    };
  }

  private responses(operation: Record<string, unknown>, file: string): ApiResponse[] {
    const responses = isRecord(operation.responses) ? operation.responses : {};
    return Object.entries(responses).slice(0, 40).flatMap(([status, entry]): ApiResponse[] => {
      const response = this.located(entry, file);
      if (!response) return [];
      const description = readString(response.value.description);
      const swaggerExamples = isRecord(response.value.examples) ? Object.values(response.value.examples)[0] : undefined;
      const body = response.value.schema !== undefined
        ? this.schemaBody("application/json", response.value.schema, response.file, swaggerExamples)
        : this.content(response);
      return [{ status, ...(description ? { description } : {}), ...(body ?? {}) }];
    });
  }

  private baseUrl(document: Record<string, unknown>, item: Record<string, unknown>, operation: Record<string, unknown>): string | undefined {
    const servers = [operation.servers, item.servers, document.servers].find((value) => Array.isArray(value) && value.length > 0);
    const server = asArray(servers)[0];
    if (isRecord(server)) {
      const variables = isRecord(server.variables) ? server.variables : {};
      return readString(server.url)?.replace(/\{([^{}]{1,100})\}/g, (match, name: string) => {
        const variable = Object.hasOwn(variables, name) ? variables[name] : undefined;
        return (isRecord(variable) ? readString(variable.default) : undefined) ?? match;
      }).replace(/\/+$/, "");
    }
    const host = readString(document.host);
    const scheme = asArray(document.schemes).includes("http") && !asArray(document.schemes).includes("https") ? "http" : "https";
    return host ? `${scheme}://${host}${(readString(document.basePath) ?? "").replace(/\/+$/, "")}` : undefined;
  }

  private auth(document: Record<string, unknown>, operation: Record<string, unknown>, file: string): ApiAuth | undefined {
    const requirements = asArray(operation.security ?? document.security).filter(isRecord);
    const name = requirements.flatMap((requirement) => Object.keys(requirement))[0];
    if (!name) return undefined;
    const components = isRecord(document.components) ? document.components : {};
    const schemes = isRecord(components.securitySchemes) ? components.securitySchemes : isRecord(document.securityDefinitions) ? document.securityDefinitions : {};
    const scheme = this.located(Object.hasOwn(schemes, name) ? schemes[name] : undefined, file)?.value;
    if (!scheme) return undefined;
    const description = readString(scheme.description);
    if (scheme.type === "apiKey") {
      const location = scheme.in === "query" || scheme.in === "cookie" ? scheme.in : "header";
      return { name: readString(scheme.name) ?? "X-API-Key", type: "apiKey", location, ...(description ? { description } : {}) };
    }
    const type = scheme.type === "basic" || scheme.scheme === "basic" ? "basic" : scheme.type === "oauth2" ? "oauth2" : "bearer";
    return { name: "Authorization", type, location: "header", ...(description ? { description } : {}) };
  }
}

function readSamples(operation: Record<string, unknown>): ApiOperation["samples"] {
  const samples = asArray(operation["x-codeSamples"] ?? operation["x-code-samples"]);
  return samples.filter(isRecord).slice(0, 30).flatMap((sample) => {
    const source = typeof sample.source === "string" ? sample.source.trim() : "";
    const lang = readString(sample.lang) ?? "text";
    return source ? [{ lang: lang.toLowerCase(), label: readString(sample.label) ?? lang, source }] : [];
  });
}

/** The method of the request that a webhook sends: the first that its item holds, usually `post`. */
function webhookMethod(item: Record<string, unknown>): (typeof HTTP_METHODS)[number] | undefined {
  return HTTP_METHODS.find((method) => isRecord(item[method]));
}

/** `/users/{id}` and `/users/{userId}` name the same operation. */
function samePath(left: string, right: string): boolean {
  if (left === right) return true;
  const normalize = (path: string) => path.replace(/\{[^{}]*\}/g, "{}").replace(/:[A-Za-z_]\w*/g, "{}").replace(/\/+$/, "").toLowerCase();
  return normalize(left) === normalize(right);
}

/** True for the text of an OpenAPI or Swagger file, from its first lines. */
export function looksLikeSpec(source: string): boolean {
  return /["']?(?:openapi|swagger)["']?\s*:\s*["']?[23]/.test(source.slice(0, 5_000)) || (source.includes('"openapi"') && source.includes('"paths"'));
}

function decodeKey(key: string): string {
  try {
    return decodeURIComponent(key).replace(/~1/g, "/").replace(/~0/g, "~");
  } catch {
    return key;
  }
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

