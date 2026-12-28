import type {
  DocsRootRouteData,
  DocsRouteData,
  DocsRoutePageData,
} from "@/src/runtime/docs-route-data";
import { notFound, redirect } from "@tanstack/react-router";
import { z } from "zod";

import { formatApiTitle } from "./api-reference";

export const docsRouteSearchSchema = z.object({
  _splat: z.string().optional(),
  demo: z.union([z.boolean(), z.string(), z.number()]).optional(),
});

export function requireDocsPageData(
  data: DocsRouteData | DocsRootRouteData,
  location: { search: Record<string, unknown>; hash: string }
): DocsRoutePageData {
  if (data.type === "redirect") {
    // The path is a parameter, not `to`: the router would read a `$` or a `{`
    // in `to` as the name of a parameter. The query string and the hash of
    // the old URL stay.
    const target =
      data.href === "/"
        ? ({ to: "/" } as const)
        : ({ to: "/$", params: { _splat: data.href.slice(1) } } as const);
    throw redirect({
      ...target,
      search: location.search,
      hash: location.hash,
      statusCode: data.status,
    });
  }

  if (
    data.type === "empty" ||
    data.type === "router_not_found" ||
    data.type === "not_found"
  ) {
    throw notFound();
  }

  return data;
}

export function getDocsPageHead(loaderData: DocsRoutePageData | undefined) {
  if (!loaderData) return {};

  const document = loaderData.document;
  const title = loaderData.routeTitle || document?.frontmatter.title;
  const apiMethod = loaderData.runtimeDocument?.ok
    ? loaderData.runtimeDocument.document.frontmatter.apiMethod
    : document?.frontmatter.apiMethod;
  const description = document?.frontmatter.description;
  const keywords = document?.frontmatter.keywords;
  const pageTitle = title
    ? `${formatApiTitle(title, apiMethod)} – ${loaderData.site.name}`
    : loaderData.site.name;
  const pageDescription = description || loaderData.site.description || "";
  const pageUrl = loaderData.canonicalUrl;

  return {
    meta: [
      { title: pageTitle },
      { name: "description", content: pageDescription },
      ...(keywords ? [{ name: "keywords", content: keywords }] : []),
      { property: "og:type", content: "article" },
      { property: "og:title", content: pageTitle },
      { property: "og:description", content: pageDescription },
      { property: "og:url", content: pageUrl },
      { name: "twitter:title", content: pageTitle },
      { name: "twitter:description", content: pageDescription },
    ],
    links: [{ rel: "canonical", href: pageUrl }],
  };
}
