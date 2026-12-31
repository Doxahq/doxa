import type { ElementType } from "react";
import { showsSiteName } from "@doxahq/site-config";
import { assetUrl } from "@/src/site-config/asset-url";
import { ConfigLink } from "@/src/site-config/config-link";
import { useSiteConfig } from "@/src/site-config/site-config-context";

import { withBasePath } from "@/src/lib/base-path";

type LogoVariant = "full" | "icon";

interface LogoProps {
  doxa?: boolean;
  variant?: LogoVariant;
  /** The width of the Doxa mark, for a site without a logo of its own. */
  size?: number;
  /** The height of the site's own logo when it shows without the name. */
  logoHeight?: number;
  className?: string;
  as?: ElementType;
}

const LOGO_ASPECT = 193 / 160;

/** A site logo next to the name is this much shorter than a logo alone. */
const LOGO_WITH_NAME_INSET = 4;

/** The widest a site logo gets, so a very long wordmark leaves room for the navigation. */
const MAX_LOGO_WIDTH = 200;

/** The font of the site name next to the logo, and of the Doxa wordmark. */
export const WORDMARK_FONT_STYLE = {
  fontFamily: "'Sora', sans-serif",
} as const;

interface SiteLogoImages {
  light: string;
  dark: string;
}

/** The site's own logo for each color mode, or null for a site that has none. */
function useSiteLogo(doxa: boolean): SiteLogoImages | null {
  const { logo } = useSiteConfig().branding;
  const light = logo.light ?? logo.dark;
  const dark = logo.dark ?? logo.light;
  if (doxa || light === null || dark === null) return null;
  return { light: assetUrl(light), dark: assetUrl(dark) };
}

/**
 * The site's own logo, at a fixed height and its own width. A logo can be a
 * square icon or a wide wordmark, so it never goes in a box of fixed shape.
 */
function SiteLogo({ images, height }: { images: SiteLogoImages; height: number }) {
  const style = { height, width: "auto", maxWidth: MAX_LOGO_WIDTH };
  return (
    <>
      <img
        src={images.light}
        alt=""
        height={height}
        style={style}
        className="block shrink-0 object-contain object-left dark:hidden"
        draggable={false}
      />
      <img
        src={images.dark}
        alt=""
        height={height}
        style={style}
        className="hidden shrink-0 object-contain object-left dark:block"
        draggable={false}
      />
    </>
  );
}

/** The Doxa mark, which a site without a logo of its own shows. */
function DoxaMark({ size }: { size: number }) {
  const height = size * LOGO_ASPECT;
  return (
    <span
      className="inline-block shrink-0"
      style={{ width: size, height }}
      aria-hidden="true"
    >
      <img
        src={withBasePath("/doxa-logo-new-dark.svg")}
        alt=""
        width={size}
        height={height}
        className="block size-full dark:hidden"
        draggable={false}
      />
      <img
        src={withBasePath("/doxa-logo-new-light.svg")}
        alt=""
        width={size}
        height={height}
        className="hidden size-full dark:block"
        draggable={false}
      />
    </span>
  );
}

export function LogoMark({
  size = 28,
  doxa = false,
}: {
  size?: number;
  doxa?: boolean;
}) {
  const images = useSiteLogo(doxa);
  if (images === null) return <DoxaMark size={size} />;
  return (
    <span className="inline-flex shrink-0" aria-hidden="true">
      <SiteLogo images={images} height={Math.round(size * LOGO_ASPECT)} />
    </span>
  );
}

export function Logo({
  variant = "full",
  size = 16,
  logoHeight = 28,
  className,
  as: Tag = "span",
  doxa = false,
}: LogoProps) {
  const config = useSiteConfig();
  const images = useSiteLogo(doxa);
  const name = doxa ? "doxa" : config.name;
  if (variant === "icon") {
    return <LogoMark size={size} doxa={doxa} />;
  }
  const showName = doxa || showsSiteName(config);

  return (
    <ConfigLink
      href={doxa ? "https://doxa.so" : config.branding.logo.href}
      title={`${name} home`}
      aria-label={`${name} home`}
      className={`flex min-w-0 items-center ${images ? "gap-2" : "gap-1.5"} ${className ?? ""}`}
    >
      {images ? (
        <SiteLogo
          images={images}
          height={showName ? logoHeight - LOGO_WITH_NAME_INSET : logoHeight}
        />
      ) : (
        <DoxaMark size={size} />
      )}
      {showName && (
        <Tag
          className="truncate text-[1em] font-semibold text-foreground"
          style={WORDMARK_FONT_STYLE}
        >
          {name}
        </Tag>
      )}
    </ConfigLink>
  );
}
