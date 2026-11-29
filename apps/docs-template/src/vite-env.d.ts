/// <reference types="vite/client" />

interface ImportMetaEnv {
  /**
   * True only in the platform renderer build (`DOXA_RENDERER_BUILD=platform`).
   * That build reads every page through the dispatcher binding, so it leaves
   * the local content source out of the server bundle.
   */
  readonly DOXA_OMIT_LOCAL_CONTENT_SOURCE?: boolean;
  /**
   * True when the build serves published sites: the platform renderer build
   * and the `pnpm dev` renderer. Its chat asks the platform at `/__doxa/chat`.
   */
  readonly DOXA_PLATFORM_CHAT?: boolean;
}
