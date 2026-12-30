import React, { type PropsWithChildren, type ReactNode } from "react";
import { Embed } from "@doxahq/docs-prose";

import {
  ApiEndpoint,
  ApiParam,
  ApiParams,
  ApiRequestExample,
  ApiResponseExample,
} from "../components/markdown/api-endpoint";

function cx(...values: (string | false | null | undefined)[]): string {
  return values.filter(Boolean).join(" ");
}

export function RuntimeLink({
  href = "#",
  children,
}: PropsWithChildren<{ href?: string }>) {
  const external = /^https?:\/\//i.test(href);
  return React.createElement(
    "a",
    {
      href,
      ...(external ? { target: "_blank", rel: "noopener noreferrer" } : {}),
    },
    children
  );
}

export function Card({
  title,
  description,
  href,
  icon,
  children,
}: PropsWithChildren<{
  title?: string;
  description?: string;
  href?: string;
  icon?: string;
}>) {
  const body = React.createElement(
    "div",
    { className: "doxa-card" },
    icon
      ? React.createElement("span", { className: "doxa-card-icon" }, icon)
      : null,
    title ? React.createElement("strong", null, title) : null,
    description ? React.createElement("p", null, description) : null,
    children
  );

  return href ? React.createElement(RuntimeLink, { href }, body) : body;
}

export function Accordion({
  title = "Details",
  defaultOpen = false,
  children,
}: PropsWithChildren<{ title?: string; defaultOpen?: boolean }>) {
  return React.createElement(
    "details",
    { className: "doxa-accordion", open: defaultOpen },
    React.createElement("summary", null, title),
    React.createElement("div", null, children)
  );
}

export function CardGrid({ children }: PropsWithChildren) {
  return React.createElement("div", { className: "doxa-card-grid" }, children);
}

export function Columns({ children }: PropsWithChildren) {
  return React.createElement("div", { className: "doxa-columns" }, children);
}

export function Column({ children }: PropsWithChildren) {
  return React.createElement("div", { className: "doxa-column" }, children);
}

export function Hero({
  title,
  accent,
  description,
  children,
}: PropsWithChildren<{
  title?: string;
  accent?: string;
  description?: string;
}>) {
  return React.createElement(
    "div",
    { className: "doxa-hero" },
    title || accent
      ? React.createElement(
          "h1",
          null,
          title,
          title && accent ? " " : null,
          accent ? React.createElement("span", null, accent) : null
        )
      : null,
    description ? React.createElement("p", null, description) : null,
    children
  );
}

export function Badge({ children }: PropsWithChildren) {
  return React.createElement("span", { className: "doxa-badge" }, children);
}

export function Icon({ icon }: { icon?: string }) {
  return React.createElement("span", {
    className: "doxa-icon",
    "data-icon": icon,
  });
}

export function TextStyle({ children }: PropsWithChildren) {
  return React.createElement("span", { className: "doxa-text-style" }, children);
}

export function Tooltip({
  tip,
  children,
}: PropsWithChildren<{ tip?: string }>) {
  return React.createElement(
    "span",
    { className: "doxa-tooltip", title: tip },
    children
  );
}

export function Note({
  title = "Note",
  type = "note",
  children,
}: PropsWithChildren<{
  title?: string;
  type?: "note" | "success" | "warning" | "danger" | "info";
}>) {
  return React.createElement(
    "aside",
    { className: cx("doxa-note", `doxa-note-${type}`) },
    title ? React.createElement("strong", null, `${title}:`) : null,
    React.createElement("div", null, children)
  );
}

export function Step({ children }: PropsWithChildren) {
  const items = React.Children.toArray(children);
  return React.createElement(
    "div",
    { className: "doxa-steps" },
    items.map((child, index) =>
      React.createElement(
        "div",
        { className: "doxa-step", key: index },
        React.createElement(
          "span",
          { className: "doxa-step-number" },
          index + 1
        ),
        React.createElement("div", null, child)
      )
    )
  );
}

export function StepItem({
  title,
  children,
}: PropsWithChildren<{ title?: string }>) {
  return React.createElement(
    "section",
    null,
    title ? React.createElement("h3", null, title) : null,
    children
  );
}

export function FileTree({ children }: PropsWithChildren) {
  return React.createElement("pre", { className: "doxa-file-tree" }, children);
}

export function Folder({
  name,
  children,
}: PropsWithChildren<{ name?: string }>) {
  return React.createElement("span", null, name ? `${name}/` : "", children);
}

export function File({ name }: { name?: string }) {
  return React.createElement("span", null, name ?? "");
}

export function Mermaid({
  chart,
  children,
}: PropsWithChildren<{ chart?: string }>) {
  return React.createElement(
    "pre",
    { className: "doxa-mermaid" },
    chart ?? children
  );
}

export function Tabs({ children }: PropsWithChildren) {
  return React.createElement("div", { className: "doxa-tabs" }, children);
}

export function TabsList({ children }: PropsWithChildren) {
  return React.createElement("div", { className: "doxa-tabs-list" }, children);
}

export function TabsTrigger({
  children,
}: PropsWithChildren<{ value?: string }>) {
  return React.createElement(
    "span",
    { className: "doxa-tabs-trigger" },
    children
  );
}

export function TabsContent({
  children,
}: PropsWithChildren<{ value?: string }>) {
  return React.createElement(
    "div",
    { className: "doxa-tabs-content" },
    children
  );
}

export function Pre({ children, ...props }: { children?: ReactNode }) {
  return React.createElement("pre", props, children);
}

export const runtimeComponents = {
  a: RuntimeLink,
  Accordion,
  ApiEndpoint,
  ApiParam,
  ApiParams,
  ApiRequestExample,
  ApiResponseExample,
  Badge,
  Card,
  CardGrid,
  Column,
  Columns,
  Embed,
  File,
  FileTree,
  Folder,
  Hero,
  Icon,
  Mermaid,
  Note,
  Step,
  StepItem,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  TextStyle,
  Tooltip,
  pre: Pre,
};

export type RuntimeMdxComponents = typeof runtimeComponents &
  Record<string, unknown>;
