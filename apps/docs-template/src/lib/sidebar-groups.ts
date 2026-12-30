import { useCallback, useEffect, useSyncExternalStore } from "react";

/**
 * A sidebar menu is a flat list: spacers, group headings, and pages. A group
 * is a heading and the pages that follow it, up to the next heading or
 * spacer. Pages before the first heading belong to no group.
 */
export type MenuBlock<TPage, TItem> =
  | { type: "item"; item: TItem; index: number }
  | {
      type: "group";
      heading: string;
      icon?: string;
      pages: TPage[];
      index: number;
    };

export function groupMenu<TItem, TPage extends TItem>(
  items: readonly TItem[],
  isHeading: (
    item: TItem
  ) => item is TItem & { heading: string; icon?: string },
  isPage: (item: TItem) => item is TPage
): MenuBlock<TPage, TItem>[] {
  const blocks: MenuBlock<TPage, TItem>[] = [];
  let group: Extract<MenuBlock<TPage, TItem>, { type: "group" }> | null = null;
  items.forEach((item, index) => {
    if (isHeading(item)) {
      group = {
        type: "group",
        heading: item.heading,
        ...(item.icon ? { icon: item.icon } : {}),
        pages: [],
        index,
      };
      blocks.push(group);
    } else if (isPage(item) && group) {
      group.pages.push(item);
    } else {
      group = null;
      blocks.push({ type: "item", item, index });
    }
  });
  return blocks;
}

// Collapsed groups, for the whole visit. They survive moves between pages,
// which remount the sidebar, and reset on a reload, where every group starts
// expanded again, as the server renders it.
const collapsed = new Set<string>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notify() {
  listeners.forEach((listener) => listener());
}

/** Whether a group is collapsed, and a setter. `key` names the group. */
export function useCollapsedGroup(
  key: string
): [boolean, (isCollapsed: boolean) => void] {
  const isCollapsed = useSyncExternalStore(
    subscribe,
    () => collapsed.has(key),
    () => false
  );
  const setCollapsed = useCallback(
    (next: boolean) => {
      if (next === collapsed.has(key)) return;
      if (next) collapsed.add(key);
      else collapsed.delete(key);
      notify();
    },
    [key]
  );
  return [isCollapsed, setCollapsed];
}

/** What the reader last did with a branch, and on which page. */
interface BranchChoice {
  open: boolean;
  pathname: string;
}

// The branches below the top level, kept like the collapsed groups above.
const branches = new Map<string, BranchChoice>();

/**
 * Whether a branch of the menu is open, and a setter. A branch starts closed,
 * except the one that holds the current page, so the server already renders
 * it open. It stays open after the reader leaves it. A branch that the reader
 * closed opens again when they go to another page inside it.
 */
export function useOpenBranch(
  key: string,
  pathname: string,
  containsCurrent: boolean
): [boolean, (open: boolean) => void] {
  const choice = useSyncExternalStore(
    subscribe,
    () => branches.get(key),
    () => undefined
  );
  const isChosenHere = choice?.pathname === pathname;
  const open = isOpenBranch(choice, pathname, containsCurrent);
  const setOpen = useCallback(
    (next: boolean) => {
      branches.set(key, { open: next, pathname });
      notify();
    },
    [key, pathname]
  );

  useEffect(() => {
    if (containsCurrent && !isChosenHere) setOpen(true);
  }, [containsCurrent, isChosenHere, setOpen]);

  return [open, setOpen];
}

export function isOpenBranch(
  choice: BranchChoice | undefined,
  pathname: string,
  containsCurrent: boolean
): boolean {
  if (!choice) return containsCurrent;
  if (containsCurrent && choice.pathname !== pathname) return true;
  return choice.open;
}
