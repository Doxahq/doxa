import { z } from "zod";
import {
  describeDocsDomainNextStep,
  docsDomainPreparationRecords,
  docsDomainSchema,
  preparesCertificateFirst,
  type DocsDomainDto,
} from "@doxahq/contracts";

/** A domain for an agent: the DTO, with the records to add and the next step in words. */
export const agentDomainSchema = docsDomainSchema.extend({
  /** Records to add before the CNAME record changes. Only for the `txt` certificate method. */
  setupRecords: z
    .array(
      z.object({
        purpose: z.enum(["ownership", "certificate"]),
        type: z.enum(["TXT", "CNAME"]),
        name: z.string(),
        value: z.string(),
        isFound: z.boolean(),
      }),
    )
    .optional(),
  /** Absent for the Doxa subdomain, which needs no setup. */
  nextStep: z.string().optional(),
});

export function toAgentDomain(domain: DocsDomainDto): z.infer<typeof agentDomainSchema> {
  const nextStep = describeDocsDomainNextStep(domain);
  return {
    ...domain,
    ...(preparesCertificateFirst(domain) ? { setupRecords: docsDomainPreparationRecords(domain) } : {}),
    ...(nextStep ? { nextStep } : {}),
  };
}
