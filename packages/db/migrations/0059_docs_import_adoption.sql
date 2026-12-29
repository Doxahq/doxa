ALTER TABLE "docs_imports" ADD COLUMN "adopted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "docs_imports" ADD COLUMN "adopted_by" text;--> statement-breakpoint
ALTER TABLE "docs_imports" ADD COLUMN "adopted_version_id" uuid;--> statement-breakpoint
ALTER TABLE "docs_imports" ADD COLUMN "change_scope" text;--> statement-breakpoint
ALTER TABLE "docs_imports" ADD CONSTRAINT "docs_imports_adopted_by_user_id_fk" FOREIGN KEY ("adopted_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "docs_imports" ADD CONSTRAINT "docs_imports_adopted_version_id_docs_versions_id_fk" FOREIGN KEY ("adopted_version_id") REFERENCES "public"."docs_versions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "docs_imports" ADD CONSTRAINT "docs_imports_change_scope" CHECK ("docs_imports"."change_scope" IS NULL OR "docs_imports"."change_scope" IN ('fix', 'fill', 'refresh'));--> statement-breakpoint
ALTER TABLE "docs_imports" ADD CONSTRAINT "docs_imports_adoption" CHECK (("docs_imports"."adopted_at" IS NULL) = ("docs_imports"."change_scope" IS NULL) AND ("docs_imports"."adopted_at" IS NULL OR "docs_imports"."kind" = 'project'));