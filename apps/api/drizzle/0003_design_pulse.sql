-- Design pulse: who joined the daily team design challenge.
CREATE TABLE "challenge_entries" (
	"org_id" uuid NOT NULL REFERENCES "orgs"("id"),
	"day" date NOT NULL,
	"user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "challenge_entries_pk" PRIMARY KEY ("org_id","day","user_id")
);--> statement-breakpoint
ALTER TABLE challenge_entries ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE challenge_entries FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY challenge_entries_org ON challenge_entries TO hub_app USING (org_id = hub_org()) WITH CHECK (org_id = hub_org());--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON challenge_entries TO hub_app;
