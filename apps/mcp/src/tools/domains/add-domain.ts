import { z } from "zod";
import { domainAddAction } from "@doxahq/api/services/agent-actions/actions/domain-add";
import { docsDomainCertificateMethodSchema } from "@doxahq/contracts";
import { MAX_DOCS_ADDRESS_LENGTH } from "@doxahq/contracts/docs-public-url";
import { additiveActionAnnotations, defineActionTool } from "../action-tool";
import { projectIdInput } from "../shared";

export const addDomainTool = defineActionTool({
  name: "add_domain",
  title: "Add a custom domain",
  description:
    "Adds a custom domain to the docs site: a hostname such as docs.example.com, or a path on the user's own site such as example.com/docs. If the hostname has a live site now, set certificateMethod to txt: the certificate is then ready before the live site moves. For a hostname, the result lists the DNS records that the user must create, and nextStep says what to do first. For a path, the user must add a proxy rule on their own site: send the path in publicUrl and everything below it, unchanged, to https://{hostname} of the result. Then call check_domain.",
  action: "domain.add",
  liveActivityKind: "domain",
  scope: "domains:write",
  annotations: additiveActionAnnotations,
  input: z
    .object({
      projectId: projectIdInput,
      hostname: z.string().trim().min(1).max(MAX_DOCS_ADDRESS_LENGTH).describe("For example docs.example.com or example.com/docs."),
      certificateMethod: docsDomainCertificateMethodSchema
        .optional()
        .describe('"txt" prepares the certificate before the DNS change, for a hostname with a live site. Leave it out for a new hostname or a path.'),
    })
    .strict(),
  result: domainAddAction.resultSchema,
  toCall: ({ projectId, hostname, certificateMethod }) => ({
    projectId,
    payload: { hostname, ...(certificateMethod ? { certificateMethod } : {}) },
  }),
});
