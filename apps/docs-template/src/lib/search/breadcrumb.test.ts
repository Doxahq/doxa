import { expect, test } from "vitest";

import { buildBreadcrumbMap } from "./breadcrumb";

test("names the groups and the parent pages over each page", () => {
  const trails = buildBreadcrumbMap([
    { title: "Welcome", href: "/" },
    { heading: "Guides" },
    { title: "Setup", href: "/setup" },
    { title: "Mac", href: "/setup/mac", depth: 1 },
    { heading: "Cloud", depth: 1 },
    { title: "AWS", href: "/aws", depth: 1 },
    { title: "FAQ", href: "/faq", icon: "zap" },
  ]);
  expect([...trails]).toEqual([
    ["/", { trail: [], icon: undefined }],
    ["/setup", { trail: ["Guides"], icon: undefined }],
    ["/setup/mac", { trail: ["Guides", "Setup"], icon: undefined }],
    ["/aws", { trail: ["Guides", "Cloud"], icon: undefined }],
    ["/faq", { trail: ["Guides"], icon: "zap" }],
  ]);
});
