import { component, isComponent, paragraph, text, type MdNode } from "../markdown/nodes";

export type FieldLocation = "path" | "query" | "header" | "cookie" | "body" | "response";

/** The headings that generated Doxa endpoint pages use. */
const GROUP_TITLES: Readonly<Record<FieldLocation, string>> = {
  path: "Path Parameters",
  query: "Query Parameters",
  header: "Header Parameters",
  cookie: "Cookie Parameters",
  body: "Body",
  response: "Response",
};

export interface ApiField {
  name: string;
  type?: string | undefined;
  location?: FieldLocation | undefined;
  required?: boolean;
  description?: MdNode[];
  defaultValue?: string | undefined;
  example?: string | undefined;
  enumValues?: readonly string[] | undefined;
}

export function apiParam(field: ApiField): MdNode {
  const description = [...(field.description ?? [])];
  // The row draws only the name, the type and the text.
  if (field.enumValues?.length) description.push(codeLine("Allowed values: ", field.enumValues));
  if (field.defaultValue !== undefined) description.push(codeLine("Default: ", [field.defaultValue]));
  const enumList = field.enumValues?.every((value) => !value.includes(",")) ? field.enumValues.join(",") : undefined;
  return component(
    "ApiParam",
    {
      name: field.name,
      type: field.type,
      location: field.location,
      required: field.required || undefined,
      enum: enumList || undefined,
      default: field.defaultValue || undefined,
      example: field.example || undefined,
    },
    description,
  );
}

function codeLine(label: string, values: readonly string[]): MdNode {
  const parts = values.flatMap((value, index): MdNode[] => [
    ...(index > 0 ? [text(", ")] : []),
    value.trim() ? { type: "inlineCode", value: value.replace(/\s+/g, " ") } : text('""'),
  ]);
  return paragraph([text(label), ...parts]);
}

/** Fields in a row. Without a title, the rows stand below the text of the page. */
export function apiParams(title: string | undefined, children: MdNode[], detail?: string): MdNode {
  return component("ApiParams", { title, detail }, children);
}

/**
 * Fields in a row become one group. The place of a field gives the heading of
 * the group. A field without a place gets none, and so does a group right
 * below a heading: the author already named it.
 */
export function groupApiParams(flow: MdNode[]): MdNode[] {
  if (!flow.some((node) => isComponent(node, "ApiParam"))) return flow;
  const result: MdNode[] = [];
  let group = null as { title: string | undefined; children: MdNode[] } | null;
  let isNamed = false;
  for (const node of flow) {
    if (!isComponent(node, "ApiParam")) {
      group = null;
      isNamed = node.type === "heading";
      result.push(node);
      continue;
    }
    const location = node.attributes?.find((attribute) => attribute.name === "location")?.value;
    const title = isNamed || !location || location === "response" ? undefined : GROUP_TITLES[location as FieldLocation];
    if (group && group.title === title) {
      group.children.push(node);
      continue;
    }
    group = { title, children: [node] };
    result.push(apiParams(title, group.children));
  }
  return result;
}

export function groupTitle(location: FieldLocation): string {
  return GROUP_TITLES[location];
}
