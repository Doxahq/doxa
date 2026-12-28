import { siteImageToken } from "../site-files";
import { imageAddress, type SiteLocation } from "./addresses";

/** At most this many images for one site. The others keep their addresses. */
const MAX_IMAGES = 20_000;

/** The images of a site read: one token for each address, the same one when two pages show one image. */
export class SiteImages {
  readonly addresses: string[] = [];
  private readonly indexes = new Map<string, number>();
  private readonly location: SiteLocation;

  constructor(location: SiteLocation) {
    this.location = location;
  }

  /** The token of an image of the page at `pageUrl`, or null for an address that is not on the web. */
  token(address: string, pageUrl: string): string | null {
    const absolute = imageAddress(address.trim(), pageUrl, this.location);
    if (absolute === null) return null;
    let index = this.indexes.get(absolute);
    if (index === undefined) {
      if (this.addresses.length >= MAX_IMAGES) return null;
      index = this.addresses.length;
      this.addresses.push(absolute);
      this.indexes.set(absolute, index);
    }
    return siteImageToken(index);
  }
}
