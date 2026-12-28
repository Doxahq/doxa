CREATE TABLE "docs_import_tool_requests" (
	"user_id" text NOT NULL,
	"tool" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "docs_import_tool_requests_user_id_tool_pk" PRIMARY KEY("user_id","tool")
);
--> statement-breakpoint
ALTER TABLE "docs_imports" ADD COLUMN "source_kind" text DEFAULT 'repository' NOT NULL;--> statement-breakpoint
ALTER TABLE "docs_imports" ADD COLUMN "ownership_confirmed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "docs_import_tool_requests" ADD CONSTRAINT "docs_import_tool_requests_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;