ALTER TYPE "public"."docs_domain_kind" ADD VALUE 'subpath';--> statement-breakpoint
ALTER TABLE "docs_domains" ADD COLUMN "public_url" text;--> statement-breakpoint
ALTER TABLE "docs_prerender_tasks" ADD COLUMN "public_url" text;