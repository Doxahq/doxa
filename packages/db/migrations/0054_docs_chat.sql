CREATE TABLE "docs_chat_conversations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"client_conversation_id" text NOT NULL,
	"visitor_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_message_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "docs_chat_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"conversation_id" uuid NOT NULL,
	"site_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"question" text NOT NULL,
	"answer" text,
	"outcome" text NOT NULL,
	"scope" text,
	"fallback_reason" text,
	"citations" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"page_href" text,
	"credits_charged" integer DEFAULT 0 NOT NULL,
	"model_cost_usd" numeric(12, 6),
	"latency_ms" integer,
	"feedback" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "docs_chat_messages_outcome" CHECK ("docs_chat_messages"."outcome" IN ('answered', 'no_answer', 'fallback', 'failed')),
	CONSTRAINT "docs_chat_messages_feedback" CHECK ("docs_chat_messages"."feedback" IS NULL OR "docs_chat_messages"."feedback" IN (-1, 1))
);
--> statement-breakpoint
CREATE TABLE "docs_chat_settings" (
	"project_id" uuid PRIMARY KEY NOT NULL,
	"monthly_credit_cap" integer NOT NULL,
	"updated_by_user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "docs_chat_settings_monthly_cap" CHECK ("docs_chat_settings"."monthly_credit_cap" >= 0)
);
--> statement-breakpoint
CREATE TABLE "docs_chat_usage_daily" (
	"day" date NOT NULL,
	"site_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"questions" integer DEFAULT 0 NOT NULL,
	"answered" integer DEFAULT 0 NOT NULL,
	"no_answer" integer DEFAULT 0 NOT NULL,
	"fallback" integer DEFAULT 0 NOT NULL,
	"failed" integer DEFAULT 0 NOT NULL,
	"credits_used" integer DEFAULT 0 NOT NULL,
	"model_runs" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "docs_chat_usage_daily_day_site_id_pk" PRIMARY KEY("day","site_id")
);
--> statement-breakpoint
CREATE TABLE "docs_chat_usage_settlements" (
	"answer_id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "credit_reservations" DROP CONSTRAINT "credit_reservations_markup_positive";--> statement-breakpoint
ALTER TABLE "docs_search_indexes" ADD COLUMN "search_box_provider" text;--> statement-breakpoint
ALTER TABLE "docs_search_indexes" ADD COLUMN "serves_chat" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "docs_sites" ADD COLUMN "chat_index_key" text;--> statement-breakpoint
ALTER TABLE "docs_chat_conversations" ADD CONSTRAINT "docs_chat_conversations_site_id_docs_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."docs_sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "docs_chat_messages" ADD CONSTRAINT "docs_chat_messages_conversation_id_docs_chat_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."docs_chat_conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "docs_chat_settings" ADD CONSTRAINT "docs_chat_settings_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "docs_chat_conversations_client_idx" ON "docs_chat_conversations" USING btree ("site_id","client_conversation_id","visitor_hash");--> statement-breakpoint
CREATE INDEX "docs_chat_conversations_project_idx" ON "docs_chat_conversations" USING btree ("project_id","last_message_at");--> statement-breakpoint
CREATE INDEX "docs_chat_messages_project_idx" ON "docs_chat_messages" USING btree ("project_id","created_at");--> statement-breakpoint
CREATE INDEX "docs_chat_messages_conversation_idx" ON "docs_chat_messages" USING btree ("conversation_id","created_at");--> statement-breakpoint
CREATE INDEX "docs_chat_usage_daily_project_idx" ON "docs_chat_usage_daily" USING btree ("project_id","day");--> statement-breakpoint
CREATE INDEX "docs_chat_usage_settlements_created_idx" ON "docs_chat_usage_settlements" USING btree ("created_at");--> statement-breakpoint
ALTER TABLE "credit_reservations" ADD CONSTRAINT "credit_reservations_markup_valid" CHECK ("credit_reservations"."markup_hundredths" > 0 OR ("credit_reservations"."markup_hundredths" = 0 AND "credit_reservations"."cap_credits" = "credit_reservations"."base_credits"));