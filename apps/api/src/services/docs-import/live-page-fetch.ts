/**
 * One page of a live docs site, as the comparison and the sitemap reader
 * take it. The site reader Worker fetches it (`site-fetcher.ts`): the API
 * never opens such an address itself.
 */
export type LivePage =
  /** `url` is the address that answered, after its redirects. */
  | { ok: true; url: string; body: string }
  /** `status` is null when the site gave no usable answer. */
  | { ok: false; status: number | null };
