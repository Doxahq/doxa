import type { Env } from "../../env";

export type TypesenseHostEnv = Partial<
  Pick<Env, "SEARCH_TYPESENSE_ENABLED" | "SEARCH_TYPESENSE_HOST">
>;

/**
 * The search cluster this deployment uses, or null when it uses none.
 *
 * Without `SEARCH_TYPESENSE_ENABLED`, Typesense is on: production does not set
 * it. When it is set, only `true` turns Typesense on, so a typing error in
 * local development cannot connect to a real cluster.
 */
export function typesenseHostOf(env: TypesenseHostEnv): string | null {
  const enabled = env.SEARCH_TYPESENSE_ENABLED?.trim();
  if (enabled && enabled !== "true") return null;
  return env.SEARCH_TYPESENSE_HOST?.trim() || null;
}
