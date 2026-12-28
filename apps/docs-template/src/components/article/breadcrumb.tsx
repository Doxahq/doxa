import { Fragment } from "react";
import { LuHouse } from "react-icons/lu";

import { PageRoutes } from "@/src/lib/pageroutes";
import { Link } from "@/src/lib/transition";
import {
  Breadcrumb,
  BreadcrumbEllipsis,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/src/components/ui/breadcrumb";
import { toTitleCase } from "@/utils/toTitleCase";

export function ArticleBreadcrumb({
  paths,
  pageHrefs,
  homeHref,
}: {
  paths: string[];
  /** Every page of the site: a folder without a page of its own gets no link. */
  pageHrefs: ReadonlySet<string>;
  homeHref?: string | null;
}) {
  return (
    <div className="pb-5">
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink asChild>
              <Link
                title="Documentation Home"
                aria-label="Documentation Home"
                href={homeHref ?? PageRoutes[0]?.href ?? "/"}
              >
                <LuHouse className="h-3.5 w-3.5" />
              </Link>
            </BreadcrumbLink>
          </BreadcrumbItem>

          {paths.length > 2 ? (
            <>
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                <FolderCrumb
                  path={paths[0]}
                  href={`/${paths[0]}`}
                  pageHrefs={pageHrefs}
                />
              </BreadcrumbItem>

              <BreadcrumbSeparator />
              <BreadcrumbItem>
                <BreadcrumbEllipsis className="h-1" />
              </BreadcrumbItem>

              <BreadcrumbSeparator />
              <BreadcrumbItem>
                <BreadcrumbPage>
                  {toTitleCase(paths[paths.length - 1])}
                </BreadcrumbPage>
              </BreadcrumbItem>
            </>
          ) : (
            paths.map((path, index) => {
              const href = `/${paths.slice(0, index + 1).join("/")}`;

              return (
                <Fragment key={path}>
                  <BreadcrumbSeparator />
                  <BreadcrumbItem>
                    {index < paths.length - 1 ? (
                      <FolderCrumb
                        path={path}
                        href={href}
                        pageHrefs={pageHrefs}
                      />
                    ) : (
                      <BreadcrumbPage>{toTitleCase(path)}</BreadcrumbPage>
                    )}
                  </BreadcrumbItem>
                </Fragment>
              );
            })
          )}
        </BreadcrumbList>
      </Breadcrumb>
    </div>
  );
}

/** A step above the current page, with a link when it is a page itself. */
function FolderCrumb({
  path,
  href,
  pageHrefs,
}: {
  path: string;
  href: string;
  pageHrefs: ReadonlySet<string>;
}) {
  const label = toTitleCase(path);
  if (!pageHrefs.has(href)) return <span>{label}</span>;
  return (
    <BreadcrumbLink asChild>
      <Link title={label} aria-label={label} href={href}>
        {label}
      </Link>
    </BreadcrumbLink>
  );
}
