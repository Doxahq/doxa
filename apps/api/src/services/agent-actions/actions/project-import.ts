import { PlanLimitError } from "@doxahq/billing";
import { createDocsImportInputSchema, docsImportSchema } from "@doxahq/contracts/docs-import";
import { ALL_APPROVAL_MODES, DEFAULT_TTL_HOURS } from "../action-definition";
import { billingRefusalActionError } from "../billing-refusal";
import { FRESH } from "../freshness";
import { definePrincipalAction } from "../registered-action";
import { emptySchema } from "./shared";

// Like `project.create`: an agent makes personal projects, so a team is refused.
const payloadSchema = createDocsImportInputSchema.omit({ teamId: true }).strict();

export const projectImportAction = definePrincipalAction({
  kind: "project.import",
  payloadVersion: 1,
  title: "Import docs into a new project",
  scope: "projects:write",
  capability: "project.create",
  payloadSchema,
  snapshotSchema: emptySchema,
  /** The import as it was started. It goes on after the action. */
  resultSchema: docsImportSchema,
  approval: { defaultMode: "allow", allowedModes: ALL_APPROVAL_MODES, ttlHours: DEFAULT_TTL_HOURS },
  review: { kind: "approval_page" },
  targetKey: (payload) => `import:${payload.repository}`,
  reviewInputs: (payload) => ({ repository: payload.repository, name: payload.name ?? null, confirmOwnership: payload.confirmOwnership ?? false }),
  describe: (payload) => ({
    headline: `Import the docs of ${payload.repository}`,
    effects: [
      "A new project is added to your account.",
      "Its docs go live on a doxa.page address when the import is ready.",
      ...(payload.confirmOwnership ? ["You confirm that you own these docs, or have the right to copy them."] : []),
    ],
  }),
  capture: async () => ({}),
  checkFresh: async () => FRESH,
  async execute({ target, services }, payload) {
    try {
      return await services.projects.importDocs({
        userId: target.userId,
        link: payload.repository,
        name: payload.name,
        confirmOwnership: payload.confirmOwnership,
      });
    } catch (err) {
      if (err instanceof PlanLimitError) throw billingRefusalActionError(err);
      throw err;
    }
  },
});
