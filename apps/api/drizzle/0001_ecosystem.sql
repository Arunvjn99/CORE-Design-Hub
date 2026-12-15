-- Leave: work from home is its own kind (the person is available, just remote).
ALTER TABLE "leaves" DROP CONSTRAINT "leaves_kind_check";--> statement-breakpoint
ALTER TABLE "leaves" ADD CONSTRAINT "leaves_kind_check" CHECK ("kind" in ('annual','sick','comp_off','wfh','other'));--> statement-breakpoint
-- Tasks: shared comments and private notes (only the author can read a private note).
ALTER TABLE "ticket_notes" ADD COLUMN "private" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "ticket_notes" ADD COLUMN "edited_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "ticket_notes" DROP CONSTRAINT "ticket_notes_kind_check";--> statement-breakpoint
UPDATE "ticket_notes" SET "kind" = 'comment' WHERE "kind" = 'note';--> statement-breakpoint
ALTER TABLE "ticket_notes" ADD CONSTRAINT "ticket_notes_kind_check" CHECK ("kind" in ('comment','note','follow_up','state_change'));--> statement-breakpoint
ALTER TABLE "ticket_notes" ADD CONSTRAINT "ticket_notes_private_check" CHECK (NOT "private" OR "kind" = 'note');--> statement-breakpoint
CREATE FUNCTION hub_user() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;--> statement-breakpoint
CREATE POLICY ticket_notes_private ON ticket_notes AS RESTRICTIVE TO hub_app
  USING (NOT "private" OR author_id = hub_user())
  WITH CHECK (NOT "private" OR author_id = hub_user());--> statement-breakpoint
-- Groq (AI summaries and search answers): key encrypted like the other tokens.
ALTER TABLE "integration_settings" ADD COLUMN "groq_key_enc" text;--> statement-breakpoint
ALTER TABLE "integration_settings" ADD COLUMN "groq_model" text;--> statement-breakpoint
-- Analytics synced from CORE AI Studio and Core Pixel.
ALTER TABLE "integration_settings" ADD COLUMN "analytics_status" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
CREATE TABLE "app_usage_daily" (
	"org_id" uuid NOT NULL REFERENCES "orgs"("id"),
	"app" text NOT NULL,
	"email" text NOT NULL,
	"day" date NOT NULL,
	"designs" integer DEFAULT 0 NOT NULL,
	"runs" integer DEFAULT 0 NOT NULL,
	"input_tokens" bigint DEFAULT 0 NOT NULL,
	"output_tokens" bigint DEFAULT 0 NOT NULL,
	"cost_usd" numeric(12, 4) DEFAULT '0' NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "app_usage_daily_pk" PRIMARY KEY ("org_id","app","email","day"),
	CONSTRAINT "app_usage_daily_app_check" CHECK ("app" in ('ai_studio','pixel'))
);--> statement-breakpoint
ALTER TABLE app_usage_daily ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE app_usage_daily FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY app_usage_daily_org ON app_usage_daily TO hub_app USING (org_id = hub_org()) WITH CHECK (org_id = hub_org());--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON app_usage_daily TO hub_app;
