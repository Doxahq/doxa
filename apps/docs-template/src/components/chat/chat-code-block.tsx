import type { Element, ElementContent } from "hast";
import { Children, isValidElement, type ReactNode } from "react";
import type { ExtraProps } from "react-markdown";

import Pre from "@/src/components/ui/pre";

/** A fence as the reader wrote it: its language and its text without highlight markup. */
export interface CodeFence {
  language: string | undefined;
  text: string;
}

const LANGUAGE_CLASS = /^language-(.+)$/;

/**
 * The fence of a `<pre>` from react-markdown, read from the syntax tree: the
 * language from the code's `language-*` class, and the text of every node, so
 * the copied code has no markup of the highlighter.
 */
export function codeFenceOf(pre: Element | undefined): CodeFence {
  const code = pre?.children.find(
    (child): child is Element => child.type === "element" && child.tagName === "code"
  );
  if (!code) return { language: undefined, text: "" };
  return {
    language: languageOf(code),
    text: textOf(code).replace(/\n$/, ""),
  };
}

function languageOf(code: Element): string | undefined {
  // hast keeps `className` as a list of class names.
  const names = code.properties.className;
  for (const name of Array.isArray(names) ? names : []) {
    const match = LANGUAGE_CLASS.exec(String(name));
    if (match) return match[1];
  }
  return undefined;
}

function textOf(node: ElementContent): string {
  if (node.type === "text") return node.value;
  if (node.type === "element") return node.children.map(textOf).join("");
  return "";
}

/** The props that react-markdown gives the element it made for the `<code>` inside a `<pre>`. */
interface CodeElementProps {
  className?: string;
  children?: ReactNode;
}

/**
 * A code block in a chat answer, drawn as the docs draw one: the language and
 * a copy button at the top right of a card. The card is darker than the
 * answer bubble (`bg-background` on `bg-muted`), and the code starts below the
 * button, so a long first line never runs under it in the narrow panel.
 *
 * It draws the `<code>` itself from the props of the element react-markdown
 * made, so the inline `code` component never styles a block.
 */
export function ChatCodeBlock({ node, children }: { children?: ReactNode } & ExtraProps) {
  const fence = codeFenceOf(node);
  const code = Children.toArray(children).find(isValidElement<CodeElementProps>);
  return (
    <Pre
      raw={fence.text}
      data-language={fence.language}
      // Outside `.prose`: the card owns its spacing, color and font.
      containerClassName="not-prose my-3"
      className="chat-code-block m-0 overflow-x-auto rounded-lg border border-border bg-background font-mono text-xs leading-relaxed"
    >
      <code className={`block min-w-fit pt-11 pb-3 sm:pt-12 ${code?.props.className ?? ""}`}>
        {code?.props.children}
      </code>
    </Pre>
  );
}
