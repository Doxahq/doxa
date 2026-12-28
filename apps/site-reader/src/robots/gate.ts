import type { RobotsCache } from "./cache";
import { policyAllows, type RobotsPolicy } from "./policy";

export interface RobotsGate {
  allows(url: URL): Promise<boolean>;
}

/**
 * The robots check of one call. Each origin's robots.txt is read once: from
 * the isolate cache, or by `load`, which the call's pages of that origin
 * share while it runs.
 */
export function createRobotsGate(deps: {
  cache: RobotsCache;
  now: () => number;
  load: (origin: string) => Promise<RobotsPolicy>;
}): RobotsGate {
  const pending = new Map<string, Promise<RobotsPolicy>>();

  const policyOf = (origin: string): Promise<RobotsPolicy> => {
    const cached = deps.cache.get(origin, deps.now());
    if (cached) return Promise.resolve(cached);
    let loading = pending.get(origin);
    if (!loading) {
      loading = deps.load(origin).then((policy) => {
        deps.cache.set(origin, policy, deps.now());
        pending.delete(origin);
        return policy;
      });
      pending.set(origin, loading);
    }
    return loading;
  };

  return {
    async allows(url) {
      return policyAllows(await policyOf(url.origin), url);
    },
  };
}
