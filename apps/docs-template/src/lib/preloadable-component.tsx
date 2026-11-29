import { lazy, useState, type ComponentType } from "react";

export interface PreloadableComponent<Props extends object> {
  /** Starts the code download once. It never rejects: a failed load can start again. */
  preload: () => Promise<void>;
  /**
   * Draws the component. Put it inside a `Suspense`: it suspends only when
   * its code has not loaded yet.
   */
  Component: ComponentType<Props>;
}

/**
 * A lazy component whose code can load before its first draw.
 *
 * `React.lazy` suspends on the first draw even when its code is in the cache,
 * and React holds a Suspense reveal for up to 300 ms after a fallback. So a
 * panel that opens on a click opens late. After `preload`, this component
 * draws in the same commit as the click, with no Suspense fallback.
 */
export function preloadableComponent<Props extends object>(
  load: () => Promise<ComponentType<Props>>
): PreloadableComponent<Props> {
  let loaded: ComponentType<Props> | null = null;
  let loading: Promise<ComponentType<Props>> | null = null;

  const loadOnce = (): Promise<ComponentType<Props>> => {
    loading ??= load().then(
      (component) => {
        loaded = component;
        return component;
      },
      (error: unknown) => {
        loading = null;
        throw error;
      }
    );
    return loading;
  };

  const Lazy = lazy(async () => ({ default: await loadOnce() }));

  function Preloadable(props: Props) {
    // Chosen once for each mount. A change from `Lazy` to the loaded
    // component is a new component type, which would remount the tree.
    const [Draw] = useState<ComponentType<Props>>(() => loaded ?? Lazy);
    return <Draw {...props} />;
  }

  return {
    preload: () =>
      loadOnce().then(
        () => undefined,
        () => undefined
      ),
    Component: Preloadable,
  };
}
