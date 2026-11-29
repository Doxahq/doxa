import {
  isRemoteSearchProvider,
  type DocsSearchProvider,
  type DocsSearchRemoteProvider,
} from "@doxahq/contracts/docs-search";
import { searchIndexPathForPrefix } from "@doxahq/docs-engine";
import { parseRuntimeSearchArtifact } from "@doxahq/docs-search";
import type { SearchIndexFacts } from "@doxahq/docs-search/providers";
import { searchProviderChoiceSchema } from "@doxahq/site-config";
import { z } from "zod";

import { abortable } from "./abortable";
import { DOCS_SEARCH_TASK_BUDGET_MS } from "./limits";
import { withPageCode } from "./page-code";
import { decideSearchTarget, PRIVATE_DOCS_SEARCH_TARGET, type DocsSearchTarget } from "./search-target";
import type { DocsSearchWriters } from "./providers";
import type { SearchPolicyService } from "./policy";

/** A claimed task: everything comes from the database, never from a request. */
export interface ClaimedDocsSearchTask {
  id: string;
  siteId: string;
  versionId: string;
  projectId: string;
  artifactPrefix: string;
  attempts: number;
  claimToken: string;
}

/** A live version that the scheduler compares with its wanted provider. */
export interface DocsSearchRecheck {
  id: string;
  siteId: string;
  versionId: string;
  projectId: string;
  artifactPrefix: string;
  status: string;
  provider: string | null;
  indexKey: string | null;
  siteProvider: string;
  siteIndexKey: string | null;
  servesChat: boolean;
  siteChatIndexKey: string | null;
}

/**
 * The result of one build. `chat` is present only when the build serves the
 * docs chat; it names what the search box serves, which can be browser search
 * while the build is remote.
 */
export interface DocsSearchBuildOutcome {
  provider: DocsSearchProvider;
  facts: SearchIndexFacts | null;
  chat?: { searchBox: DocsSearchProvider };
}

export interface DocsSearchTaskStore {
  claimNext(ids?: readonly string[]): Promise<ClaimedDocsSearchTask | null>;
  /**
   * The index to write, or null if the worker must not write. `servesChat`
   * is part of the index's shape (a chat index has the `code` field), so a
   * change of it never reuses the old index.
   */
  beginWrite(
    task: ClaimedDocsSearchTask,
    provider: DocsSearchRemoteProvider,
    servesChat: boolean,
  ): Promise<string | null>;
  complete(task: ClaimedDocsSearchTask, outcome: DocsSearchBuildOutcome): Promise<void>;
  fail(task: ClaimedDocsSearchTask, error: string): Promise<void>;
  listRechecks(): Promise<DocsSearchRecheck[]>;
  markRechecked(id: string): Promise<void>;
  reopen(id: string): Promise<void>;
}

export interface DocsSearchIndexWorkerDeps {
  tasks: DocsSearchTaskStore;
  policy: SearchPolicyService;
  writers: DocsSearchWriters;
  read(key: string): Promise<string | null>;
  /** False when the production site sits behind an access gate. */
  isPublic: boolean;
}

const MAX_TASKS_PER_RUN = 10;

/** The parts of the published site settings that decide search. */
const siteSearchSettingsSchema = z.object({
  features: z
    .object({
      searchProvider: searchProviderChoiceSchema.optional(),
      ai: z.object({ chat: z.boolean().optional() }).optional(),
    })
    .optional(),
});

interface SiteSearchSettings {
  choice: DocsSearchProvider | undefined;
  chatOn: boolean;
}

/** Sends a published version's search documents to its provider. */
export class DocsSearchIndexWorker {
  constructor(private readonly deps: DocsSearchIndexWorkerDeps) {}

  /**
   * Runs due tasks one at a time, inside the budget. A stalled provider or a
   * stalled read costs this run its budget, so it cannot hold the other jobs.
   */
  async run(
    ids?: readonly string[],
    signal: AbortSignal = AbortSignal.timeout(DOCS_SEARCH_TASK_BUDGET_MS),
  ): Promise<{ processed: number }> {
    let processed = 0;
    while (processed < MAX_TASKS_PER_RUN && !signal.aborted) {
      const task = await this.deps.tasks.claimNext(ids);
      if (!task) break;
      await this.process(task, signal);
      processed += 1;
    }
    return { processed };
  }

  /**
   * Compares live versions with the provider they should use now, so a plan
   * change, a new credential or a lost index repairs itself. A row that cannot
   * be checked goes to the back of the line, so one bad row cannot hold the
   * others.
   */
  async reconcile(signal: AbortSignal): Promise<{ reopened: number }> {
    let reopened = 0;
    for (const row of await this.deps.tasks.listRechecks()) {
      if (signal.aborted) break;
      try {
        if (await abortable(this.needsWork(row, signal), signal)) {
          await this.deps.tasks.reopen(row.id);
          reopened += 1;
          continue;
        }
      } catch (error) {
        console.warn(
          JSON.stringify({
            event: "docs_search_recheck_failed",
            siteId: row.siteId,
            errorClass: error instanceof Error ? error.name : "UnknownError",
          }),
        );
      }
      await this.deps.tasks.markRechecked(row.id);
    }
    return { reopened };
  }

  private async needsWork(
    row: DocsSearchRecheck,
    signal: AbortSignal,
  ): Promise<boolean> {
    if (row.status === "failed" || row.status === "superseded") return true;
    const target = await this.chooseTarget(row);
    if (row.provider !== target.build || row.siteProvider !== target.searchBox) return true;
    if (row.servesChat !== target.chat) return true;
    if (!isRemoteSearchProvider(target.build)) {
      return row.siteIndexKey !== null || row.siteChatIndexKey !== null;
    }
    if (!row.indexKey) return true;
    const searchBoxKey = isRemoteSearchProvider(target.searchBox) ? row.indexKey : null;
    const chatKey = target.chat ? row.indexKey : null;
    if (row.siteIndexKey !== searchBoxKey || row.siteChatIndexKey !== chatKey) return true;
    const writer = this.deps.writers[target.build];
    if (!writer) return false;
    return !(await writer.hasIndex(row.indexKey, signal));
  }

  private async process(
    task: ClaimedDocsSearchTask,
    signal: AbortSignal,
  ): Promise<void> {
    try {
      const target = await abortable(this.chooseTarget(task), signal);
      const provider = target.build;
      if (!isRemoteSearchProvider(provider)) {
        await this.deps.tasks.complete(task, buildOutcome(target, null));
        return;
      }
      const indexKey = await this.deps.tasks.beginWrite(task, provider, target.chat);
      if (!indexKey) return;
      const facts = await this.writeRemoteIndex(task, target, provider, indexKey, signal);
      await this.deps.tasks.complete(task, buildOutcome(target, facts));
    } catch (error) {
      // The class name only: a provider message can repeat request data.
      const name = error instanceof Error ? error.name : "UnknownError";
      console.warn(
        JSON.stringify({
          event: "docs_search_index_failed",
          siteId: task.siteId,
          versionId: task.versionId,
          attempts: task.attempts,
          errorClass: name,
        }),
      );
      await this.deps.tasks.fail(task, name);
    }
  }

  /** What this version needs from search: see `decideSearchTarget`. */
  private async chooseTarget(
    task: Pick<ClaimedDocsSearchTask, "projectId" | "artifactPrefix">,
  ): Promise<DocsSearchTarget> {
    if (!this.deps.isPublic) return PRIVATE_DOCS_SEARCH_TARGET;
    const [policy, settings] = await Promise.all([
      this.deps.policy.getSearchPolicy(task.projectId),
      this.readSettings(task.artifactPrefix),
    ]);
    return decideSearchTarget({
      isPublic: true,
      policy,
      choice: settings.choice,
      chatOn: settings.chatOn,
      canWrite: (provider) => Boolean(this.deps.writers[provider]),
    });
  }

  private async readSettings(artifactPrefix: string): Promise<SiteSearchSettings> {
    const none: SiteSearchSettings = { choice: undefined, chatOn: false };
    const raw = await this.deps.read(`${artifactPrefix}/settings/site.json`);
    if (!raw) return none;
    try {
      const parsed = siteSearchSettingsSchema.safeParse(JSON.parse(raw));
      if (!parsed.success) return none;
      const features = parsed.data.features;
      return { choice: features?.searchProvider, chatOn: features?.ai?.chat === true };
    } catch {
      return none;
    }
  }

  private async writeRemoteIndex(
    task: ClaimedDocsSearchTask,
    target: DocsSearchTarget,
    provider: DocsSearchRemoteProvider,
    indexKey: string,
    signal: AbortSignal,
  ): Promise<SearchIndexFacts> {
    const writer = this.deps.writers[provider];
    if (!writer) throw new Error("Search provider is not provisioned.");
    const raw = await abortable(
      this.deps.read(searchIndexPathForPrefix(task.artifactPrefix)),
      signal,
    );
    const artifact = raw ? parseRuntimeSearchArtifact(raw) : null;
    if (!artifact) throw new Error("Search documents are not readable.");
    // Only the chat searches code, so only a chat index reads the page sources.
    const documents = target.chat
      ? await withPageCode(artifact.documents, task.artifactPrefix, this.deps.read, signal)
      : artifact.documents;
    return writer.writeIndex({ indexKey, documents, signal });
  }
}

/** The outcome keeps its old shape for a version without chat. */
function buildOutcome(target: DocsSearchTarget, facts: SearchIndexFacts | null): DocsSearchBuildOutcome {
  return {
    provider: target.build,
    facts,
    ...(target.chat ? { chat: { searchBox: target.searchBox } } : {}),
  };
}
