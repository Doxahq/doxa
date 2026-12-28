import { z } from "zod";
import { aiFeaturesSchema, featuresSchema, OWNER_ONLY_AI_FIELDS } from "./schema/features";
import {
  siteConfigSchema,
  type ResolvedSiteConfig,
} from "./schema/site-config";

/**
 * The site config that a page receives: no `seo`, no `redirects` (the server
 * applies them, and a long list would grow every page), and none of the owner-only
 * chat settings. The type keeps them out of renderer code, and the schema
 * refuses a config that still carries them.
 */
export const clientSiteConfigSchema = siteConfigSchema.omit({ seo: true, redirects: true }).extend({
  features: featuresSchema
    .extend({ ai: aiFeaturesSchema.omit(OWNER_ONLY_AI_FIELDS).prefault({}) })
    .prefault({}),
});
export type ClientSiteConfig = z.output<typeof clientSiteConfigSchema>;

/**
 * The site config that the browser receives. SECURITY: the owner's chat
 * instructions and rules are for the API only, so they never reach a page.
 */
export function toClientSiteConfig(
  config: ResolvedSiteConfig,
): ClientSiteConfig {
  const { seo: _seo, redirects: _redirects, features, ...client } = config;
  const { instructions: _instructions, rules: _rules, ...ai } = features.ai;
  return { ...client, features: { ...features, ai } };
}
