import { z } from "zod";
import { assetRefSchema } from "../primitives/asset-ref";
import { hrefSchema } from "../primitives/href";

export const brandingSchema = z
  .object({
    logo: z
      .object({
        light: assetRefSchema.nullable().default(null),
        dark: assetRefSchema.nullable().default(null),
        href: hrefSchema.default("/"),
        /**
         * Whether the header shows the site name next to the logo. A config
         * without the field shows it, as before the field existed. Turn it
         * off for a wordmark: a logo that already shows the name.
         */
        showName: z.boolean().optional(),
      })
      .strict()
      .prefault({}),
    favicon: assetRefSchema.nullable().default(null),
    ogImage: assetRefSchema.nullable().default(null),
    poweredBy: z.boolean().default(true),
  })
  .strict();

/**
 * A logo at least this many times as wide as it is tall is a wordmark: it
 * holds the site name, so the header needs no name next to it.
 */
export const WORDMARK_MIN_ASPECT = 2;

/** Whether a logo of this size, in pixels, is a wordmark. */
export function isWordmarkLogo(width: number, height: number): boolean {
  return width > 0 && height > 0 && width / height >= WORDMARK_MIN_ASPECT;
}

interface LogoConfig {
  branding: {
    logo: { light: string | null; dark: string | null; showName?: boolean };
  };
}

/** Whether the header shows the site name: always without a logo of the site's own. */
export function showsSiteName(config: LogoConfig): boolean {
  const { logo } = config.branding;
  if (logo.light === null && logo.dark === null) return true;
  return logo.showName !== false;
}
