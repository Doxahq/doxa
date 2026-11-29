import { z } from "zod";
import { DOCS_CHAT_LIMITS, type DocsChatContext, type DocsChatRequest } from "./docs-chat";

/**
 * Zod schemas of the docs chat contract (`./docs-chat`). The API parses every
 * request with them. The docs page does not import this file.
 */

/** A page path on the docs site: absolute, no scheme, no host, no query. */
const docsPagePathSchema = z
  .string()
  .trim()
  .min(1)
  .max(512)
  .refine((value) => value.startsWith("/") && !value.startsWith("//") && !/[?#\s\\]/.test(value), {
    message: "Use a page path such as /guides/install.",
  });

export const docsChatPageContextSchema = z.object({
  href: docsPagePathSchema,
  title: z.string().trim().min(1).max(200),
});

const userMessageSchema = z.object({
  role: z.literal("user"),
  content: z.string().trim().min(1).max(DOCS_CHAT_LIMITS.questionChars),
  // A context that does not parse is dropped, not refused: the question still counts.
  pageContext: docsChatPageContextSchema.optional().catch(undefined),
});

const assistantMessageSchema = z.object({
  role: z.literal("assistant"),
  content: z.string().max(DOCS_CHAT_LIMITS.answerChars),
});

export const docsChatMessageSchema = z.discriminatedUnion("role", [userMessageSchema, assistantMessageSchema]);

export const docsChatRequestSchema = z
  .object({
    messages: z.array(docsChatMessageSchema).min(1).max(DOCS_CHAT_LIMITS.messages),
    conversationId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/).optional(),
  })
  .refine((request) => request.messages.at(-1)?.role === "user", {
    message: "The last message must be a question.",
    path: ["messages"],
  }) satisfies z.ZodType<DocsChatRequest>;

export const docsChatContextSchema = z.object({
  siteId: z.uuid(),
  versionId: z.uuid(),
  hostname: z.string().min(1).max(253),
  clientKey: z.string().min(1).max(64),
}) satisfies z.ZodType<DocsChatContext>;

export type ParsedDocsChatRequest = z.infer<typeof docsChatRequestSchema>;
