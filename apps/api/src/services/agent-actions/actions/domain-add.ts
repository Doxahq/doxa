import { z } from "zod";
import { docsDomainCertificateMethodSchema } from "@doxahq/contracts";
import { MAX_DOCS_ADDRESS_LENGTH } from "@doxahq/contracts/docs-public-url";
import { parseDocsAddress } from "../../../utils/docs-address";
import { ALL_APPROVAL_MODES, DEFAULT_TTL_HOURS } from "../action-definition";
import { FRESH } from "../freshness";
import { defineProjectAction } from "../registered-action";
import { agentDomainSchema, toAgentDomain } from "./domain-result";
import { emptySchema } from "./shared";

const payloadSchema = z
  .object({
    hostname: z
      .string()
      .trim()
      .min(1)
      .max(MAX_DOCS_ADDRESS_LENGTH)
      .transform(normalizeAddress),
    certificateMethod: docsDomainCertificateMethodSchema.optional(),
  })
  .strict();

/** One form for one address, for the approval request. The case of a path matters, so it stays. */
function normalizeAddress(input: string): string {
  const address = parseDocsAddress(input);
  return address
    ? `${address.hostname}${address.basePath ?? ""}`
    : input.toLowerCase();
}

export const domainAddAction = defineProjectAction({
  kind: "domain.add",
  payloadVersion: 1,
  title: "Add a custom domain",
  scope: "domains:write",
  capability: "domains.write",
  payloadSchema,
  snapshotSchema: emptySchema,
  resultSchema: agentDomainSchema,
  approval: { defaultMode: "require_approval", allowedModes: ALL_APPROVAL_MODES, ttlHours: DEFAULT_TTL_HOURS },
  review: { kind: "approval_page" },
  targetKey: (payload) => `hostname:${payload.hostname}`,
  reviewInputs: ({ hostname, certificateMethod }) => ({
    hostname,
    ...(certificateMethod ? { certificateMethod } : {}),
  }),
  describe: (payload) => ({
    headline: `Add the custom domain ${payload.hostname}`,
    effects: [
      `The site gets the custom domain ${payload.hostname}.`,
      parseDocsAddress(payload.hostname)?.basePath
        ? "You must add the proxy rule that Doxa shows before the address works."
        : "You must add the DNS records that Doxa shows before the domain works.",
      ...(payload.certificateMethod === "txt"
        ? ["Doxa prepares the certificate before the live site moves."]
        : []),
    ],
  }),
  capture: async () => ({}),
  // Nothing to compare: execution can still fail when the hostname is taken.
  checkFresh: async () => FRESH,
  async execute(execution, payload) {
    const domain = await execution.services.domains.create({
      userId: execution.target.ownerUserId,
      projectId: execution.target.projectId,
      hostname: payload.hostname,
      certificateMethod: payload.certificateMethod,
    });
    return toAgentDomain(domain);
  },
});
