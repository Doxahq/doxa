import { createCsrfMiddleware, createStart } from "@tanstack/react-start";

import { withBasePath } from "@/src/lib/base-path";

export const startInstance = createStart(() => ({
  // TanStack Start adds this check itself only when an app has no `start.ts`.
  requestMiddleware: [
    createCsrfMiddleware({ filter: ({ handlerType }) => handlerType === "serverFn" }),
  ],
  serverFns: {
    // The build fixes the server function URL at `/_serverFn/`. Without the
    // base path, the call would reach the customer's own site.
    fetch: (url, init) =>
      fetch(typeof url === "string" ? withBasePath(url) : url, init),
  },
}));
