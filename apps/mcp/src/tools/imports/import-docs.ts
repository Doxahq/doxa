import { projectImportAction } from "@doxahq/api/services/agent-actions/actions/project-import";
import { z } from "zod";
import { additiveActionAnnotations, defineActionTool } from "../action-tool";
import { forAgent, waitForImport } from "./import-state";

export const importDocsTool = defineActionTool({
  name: "import_docs",
  title: "Import docs",
  description:
    "Creates a docs project from GitBook or Mintlify docs, from the address of the live docs or from their GitHub repository. One call imports everything: pages, navigation, images and the brand. With the address of the live docs, Doxa reads the published site and needs no GitHub, but the user must confirm that they own the docs or have the right to copy them (confirmOwnership). With a GitHub repository, the user's Doxa GitHub App must be installed on it. The result has the site address and a report of what to check. If its status is still queued or running, call get_import with its id.",
  action: "project.import",
  scope: "projects:write",
  annotations: additiveActionAnnotations,
  input: z
    .object({
      repository: z
        .string()
        .trim()
        .min(1)
        .max(500)
        .describe(
          "The address of the live docs (Doxa reads the site, then compares each page with it), owner/name, or a GitHub link. Link to the docs folder when the repository holds more than docs.",
        ),
      name: z.string().trim().min(1).max(120).optional().describe("The project name. Default: the name of the docs, or of the repository."),
      confirmOwnership: z
        .literal(true)
        .optional()
        .describe("Only for the address of a live docs site, and only after the user said that they own the docs or have the right to copy them."),
    })
    .strict(),
  result: projectImportAction.resultSchema,
  toCall: (input) => ({
    projectId: null,
    payload: {
      repository: input.repository,
      ...(input.name ? { name: input.name } : {}),
      ...(input.confirmOwnership ? { confirmOwnership: true } : {}),
    },
  }),
  follow: async ({ actor, services }, started) =>
    forAgent(await waitForImport(started, () => services.imports.findOwn({ id: started.id, userId: actor.principal.userId }))),
});
