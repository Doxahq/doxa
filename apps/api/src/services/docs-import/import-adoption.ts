import type { DocsImportAdoptionDto, DocsImportChangeScope } from "@doxahq/contracts/docs-import";
import type { Env } from "../../env";
import { DocsImportAdoptionsRepository, type DocsImportAdoption, type ProjectImportState } from "../../repositories/docs-import-adoptions";
import { DocsImportsRepository } from "../../repositories/docs-imports";
import { ProjectsRepository } from "../../repositories/projects";
import { GenerationStartService, type GenerationStartOutcome } from "../generation-start";
import { DocsImportError } from "./errors";

type StartedOutcome = Extract<GenerationStartOutcome, { outcome: "started" | "already_active" }>;

export type AdoptionOutcome =
  | { outcome: "adopted"; adoption: DocsImportAdoptionDto; start: StartedOutcome }
  /** The first run did not start (billing, repository, pause), so the site stays as it was. */
  | { outcome: "start_refused"; start: Exclude<GenerationStartOutcome, StartedOutcome> };

export interface ImportAdoptionDependencies {
  adoptions: Pick<DocsImportAdoptionsRepository, "adopt" | "withdraw" | "setChangeScope" | "findAdoption" | "findImportState">;
  imports: Pick<DocsImportsRepository, "findProjectImport" | "findLatestSync">;
  projects: { getForUser(userId: string, projectId: string): Promise<{ githubRepositoryId: string | null } | null> };
  generations: Pick<GenerationStartService, "start">;
}

/**
 * Adopt mode: makes Doxa the source of an imported site, and starts the first
 * Doxabot run on it. That run reads the imported pages as its seed (the
 * admission forces it), so the site keeps its pages and URLs. The caller
 * authorizes the project: only an owner or admin adopts.
 */
export class ImportAdoptionService {
  constructor(private readonly deps: ImportAdoptionDependencies) {}

  static fromEnv(env: Env, options: { defer(work: Promise<unknown>): void }): ImportAdoptionService {
    return new ImportAdoptionService({
      adoptions: new DocsImportAdoptionsRepository(env),
      imports: new DocsImportsRepository(env),
      projects: new ProjectsRepository(env),
      generations: GenerationStartService.fromEnv(env, { defer: options.defer }),
    });
  }

  async adopt(input: {
    projectId: string;
    /** The owner pays for the run and owns the GitHub installation. */
    ownerUserId: string;
    actorUserId: string;
    changeScope: DocsImportChangeScope;
  }): Promise<AdoptionOutcome> {
    await this.assertAdoptable(input.projectId, input.ownerUserId);
    const adopted = await this.deps.adoptions.adopt({ projectId: input.projectId, userId: input.actorUserId, changeScope: input.changeScope });
    if (!adopted) throw new DocsImportError("import_adopted");

    const start = await this.deps.generations.start({
      userId: input.ownerUserId,
      projectId: input.projectId,
      // The person confirmed in the adopt dialog, so the hand-written warning does not ask again.
      force: true,
      seed: true,
      startedBy: { userId: input.actorUserId, via: "web" },
    });
    if (start.outcome !== "started" && start.outcome !== "already_active") {
      await this.deps.adoptions.withdraw(input.projectId);
      return { outcome: "start_refused", start };
    }
    return { outcome: "adopted", adoption: await this.readAdoption(input.projectId), start };
  }

  async setChangeScope(projectId: string, changeScope: DocsImportChangeScope): Promise<DocsImportAdoptionDto> {
    if (!(await this.deps.adoptions.setChangeScope(projectId, changeScope))) throw new DocsImportError("import_not_adopted");
    return this.readAdoption(projectId);
  }

  private async assertAdoptable(projectId: string, ownerUserId: string): Promise<void> {
    const [first, sync, project] = await Promise.all([
      this.deps.imports.findProjectImport(projectId),
      this.deps.imports.findLatestSync(projectId),
      this.deps.projects.getForUser(ownerUserId, projectId),
    ]);
    if (!first || !project) throw new DocsImportError("import_not_ready");
    if (first.adoptedAt) throw new DocsImportError("import_adopted");
    if (first.status !== "ready") throw new DocsImportError("import_not_ready");
    // A running sync would copy the old site over the pages after the adoption.
    if (sync && (sync.status === "queued" || sync.status === "running")) throw new DocsImportError("import_in_progress");
    if (!project.githubRepositoryId) throw new DocsImportError("repository_required");
  }

  private async readAdoption(projectId: string): Promise<DocsImportAdoptionDto> {
    const adoption = await readAdoptionDto(this.deps.adoptions, projectId);
    if (!adoption) throw new DocsImportError("import_not_adopted");
    return adoption;
  }
}

/** The adoption of a project as the dashboard reads it, or null for a site that nobody adopted. */
export async function readAdoptionDto(
  adoptions: Pick<DocsImportAdoptionsRepository, "findAdoption" | "findImportState">,
  projectId: string,
): Promise<DocsImportAdoptionDto | null> {
  const [adoption, state] = await Promise.all([adoptions.findAdoption(projectId), adoptions.findImportState(projectId)]);
  return adoption && toAdoptionDto(adoption, state);
}

function toAdoptionDto(adoption: DocsImportAdoption, state: ProjectImportState): DocsImportAdoptionDto {
  return { adoptedAt: adoption.adoptedAt.toISOString(), changeScope: adoption.changeScope, firstRunPublished: state === "adopted" };
}
