import type { Options } from "react-markdown";
import { refractor } from "refractor";
import docker from "refractor/docker";
import graphql from "refractor/graphql";
import hcl from "refractor/hcl";
import http from "refractor/http";
import jsx from "refractor/jsx";
import powershell from "refractor/powershell";
import protobuf from "refractor/protobuf";
import shellSession from "refractor/shell-session";
import toml from "refractor/toml";
import tsx from "refractor/tsx";
import rehypePrismGenerator from "rehype-prism-plus/generator";

/**
 * The code languages that chat answers color: refractor's common set (36
 * languages, such as bash, json, python, typescript and yaml) and the ones
 * below, which docs often use. All of its nearly 300 languages add about
 * 180 KB gzip to the chat code, which loads on every page of a site with
 * chat. Code in another language shows without colors.
 */
const EXTRA_LANGUAGES = [
  docker,
  graphql,
  hcl,
  http,
  jsx,
  powershell,
  protobuf,
  shellSession,
  toml,
  tsx,
];

for (const language of EXTRA_LANGUAGES) refractor.register(language);

const rehypeChatPrism = rehypePrismGenerator(refractor);

/** The rehype plugins of a chat answer. */
export const CHAT_REHYPE_PLUGINS: Options["rehypePlugins"] = [
  [rehypeChatPrism, { ignoreMissing: true }],
];
