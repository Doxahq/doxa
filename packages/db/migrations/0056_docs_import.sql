ALTER TYPE "public"."docs_prerender_task_reason" ADD VALUE 'import_publication';--> statement-breakpoint
CREATE TABLE "docs_imports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"project_id" uuid,
	"version_id" uuid,
	"user_id" text,
	"github_repository_id" uuid,
	"source_repository" text NOT NULL,
	"source_ref" text,
	"source_path" text,
	"source_commit" text,
	"source_tool" text,
	"preview_token_hash" text,
	"client_ip_key" text,
	"entry_point" text,
	"report" jsonb,
	"file_hashes" jsonb,
	"old_urls" jsonb,
	"url_check" jsonb,
	"error_code" text,
	"error_message" text,
	"lease_expires_at" timestamp with time zone,
	"attempts" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"claimed_at" timestamp with time zone,
	CONSTRAINT "docs_imports_preview_token_hash_unique" UNIQUE("preview_token_hash")
);
--> statement-breakpoint
ALTER TABLE "docs_domains" ADD COLUMN "certificate_method" text;--> statement-breakpoint
ALTER TABLE "docs_sites" ADD COLUMN "hidden_from_search_engines" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "docs_imports" ADD CONSTRAINT "docs_imports_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "docs_imports" ADD CONSTRAINT "docs_imports_version_id_docs_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."docs_versions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "docs_imports" ADD CONSTRAINT "docs_imports_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "docs_imports" ADD CONSTRAINT "docs_imports_github_repository_id_github_repositories_id_fk" FOREIGN KEY ("github_repository_id") REFERENCES "public"."github_repositories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "docs_imports_project_created_idx" ON "docs_imports" USING btree ("project_id","created_at");--> statement-breakpoint
CREATE INDEX "docs_imports_client_ip_created_idx" ON "docs_imports" USING btree ("client_ip_key","created_at");--> statement-breakpoint
CREATE INDEX "docs_imports_source_idx" ON "docs_imports" USING btree ("source_repository","source_commit");--> statement-breakpoint
CREATE INDEX "docs_imports_expires_idx" ON "docs_imports" USING btree ("expires_at") WHERE "docs_imports"."expires_at" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "docs_imports_open_idx" ON "docs_imports" USING btree ("lease_expires_at") WHERE "docs_imports"."status" IN ('queued', 'running');--> statement-breakpoint
CREATE UNIQUE INDEX "docs_imports_open_sync_idx" ON "docs_imports" USING btree ("project_id") WHERE "docs_imports"."kind" = 'sync' AND "docs_imports"."status" IN ('queued', 'running');--> statement-breakpoint
-- The owner of every unclaimed import preview. It has no account row and no
-- session, so no person can sign in to it. The address is reserved (RFC 2606).
INSERT INTO "user" ("id", "name", "email", "emailVerified") VALUES ('doxa-import-previews', 'Doxa import previews', 'import-previews@doxa.invalid', false) ON CONFLICT DO NOTHING;
