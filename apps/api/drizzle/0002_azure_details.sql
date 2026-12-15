-- Azure details: parent/child links, sprint, tags, board column, severity, effort and Azure's own dates.
ALTER TABLE "tickets" ADD COLUMN "parent_ado_id" integer;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "parent_title" text;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "parent_type" text;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "iteration_path" text;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "tags" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "board_column" text;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "severity" text;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "effort" numeric(8, 2);--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "comment_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "ado_created_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "activated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "closed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "ado_changed_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "tickets_org_parent" ON "tickets" ("org_id", "parent_ado_id");--> statement-breakpoint
-- Groq: the model is now picked automatically from the key's models; forget the old fixed default.
ALTER TABLE "integration_settings" ALTER COLUMN "groq_model" DROP DEFAULT;--> statement-breakpoint
UPDATE "integration_settings" SET "groq_model" = NULL WHERE "groq_model" = 'llama-3.3-70b-versatile';
