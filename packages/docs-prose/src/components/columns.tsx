import { Children, isValidElement, type ReactNode } from "react";

import { cn } from "../lib/cn";

const COLUMNS_CLASS: Readonly<Record<string, string>> = {
  1: "",
  2: "md:grid-cols-2",
  3: "md:grid-cols-3",
  4: "md:grid-cols-2 lg:grid-cols-4",
};

export interface ColumnsProps {
  /** 1 to 4. Without it, each `<Column>` gets its own place in one row. */
  columns?: number | string;
  children?: ReactNode;
}

/** Blocks beside each other. A phone shows them one below the other. */
export function Columns({ columns, children }: ColumnsProps) {
  const count = columns ?? Math.min(4, Children.toArray(children).filter(isValidElement).length);
  return (
    <div className={cn("my-5 grid grid-cols-1 gap-x-6 gap-y-4", COLUMNS_CLASS[String(count)] ?? COLUMNS_CLASS[2])}>
      {children}
    </div>
  );
}

export function Column({ children }: { children?: ReactNode }) {
  return <div className="min-w-0 [&>:first-child]:mt-0 [&>:last-child]:mb-0">{children}</div>;
}
