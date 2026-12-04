import {
  ThemeProvider as NextThemesProvider,
  ThemeProviderProps,
} from "next-themes";

import { readBasePath } from "@/src/lib/base-path";

/**
 * The browser key of the visitor's theme on a subpath. The docs share their
 * browser storage with the customer's own site there, and `theme`, the default
 * of `next-themes`, can be the key of that site too.
 */
const SUBPATH_THEME_STORAGE_KEY = "doxa:theme";

export function ThemeProvider({ children, ...props }: ThemeProviderProps) {
  return (
    <NextThemesProvider
      {...(readBasePath() ? { storageKey: SUBPATH_THEME_STORAGE_KEY } : {})}
      {...props}
    >
      {children}
    </NextThemesProvider>
  );
}
