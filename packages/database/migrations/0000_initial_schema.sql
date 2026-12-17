CREATE TABLE "child_profiles" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"nickname" text NOT NULL,
	"age_band" text NOT NULL,
	"preferences" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "child_profiles_id_user_id_key" UNIQUE("id","user_id"),
	CONSTRAINT "child_profiles_nickname_length" CHECK (char_length("child_profiles"."nickname") BETWEEN 1 AND 30 AND "child_profiles"."nickname" = btrim("child_profiles"."nickname")),
	CONSTRAINT "child_profiles_age_band" CHECK ("child_profiles"."age_band" IN ('4-5', '6-8')),
	CONSTRAINT "child_profiles_preferences_object" CHECK (jsonb_typeof("child_profiles"."preferences") = 'object')
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "users_email_normalised" CHECK (char_length("users"."email") BETWEEN 3 AND 254 AND "users"."email" = lower(btrim("users"."email"))),
	CONSTRAINT "users_password_hash_present" CHECK (char_length("users"."password_hash") > 0)
);
--> statement-breakpoint
CREATE TABLE "adventure_catalogue" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"content_key" text NOT NULL,
	"published_version" text,
	"status" text DEFAULT 'draft' NOT NULL,
	"title" text NOT NULL,
	"summary" text NOT NULL,
	"parent_preview" text NOT NULL,
	"age_bands" text[] NOT NULL,
	"estimated_minutes" integer NOT NULL,
	"activity_categories" text[] DEFAULT '{}'::text[] NOT NULL,
	"supervision_level" text NOT NULL,
	"setting" text NOT NULL,
	"required_materials" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "adventure_catalogue_content_key_key" UNIQUE("content_key"),
	CONSTRAINT "adventure_catalogue_content_key_format" CHECK ("adventure_catalogue"."content_key" ~ '^[a-z0-9]+([-_.][a-z0-9]+)*$'),
	CONSTRAINT "adventure_catalogue_status" CHECK ("adventure_catalogue"."status" IN ('draft', 'published', 'withdrawn')),
	CONSTRAINT "adventure_catalogue_published_version" CHECK ("adventure_catalogue"."status" = 'draft' OR "adventure_catalogue"."published_version" IS NOT NULL),
	CONSTRAINT "adventure_catalogue_title_length" CHECK (char_length("adventure_catalogue"."title") BETWEEN 1 AND 120),
	CONSTRAINT "adventure_catalogue_summary_length" CHECK (char_length("adventure_catalogue"."summary") BETWEEN 1 AND 500),
	CONSTRAINT "adventure_catalogue_parent_preview_length" CHECK (char_length("adventure_catalogue"."parent_preview") BETWEEN 1 AND 2000),
	CONSTRAINT "adventure_catalogue_age_bands" CHECK (cardinality("adventure_catalogue"."age_bands") >= 1 AND "adventure_catalogue"."age_bands" <@ ARRAY['4-5', '6-8']::text[]),
	CONSTRAINT "adventure_catalogue_estimated_minutes" CHECK ("adventure_catalogue"."estimated_minutes" BETWEEN 1 AND 240),
	CONSTRAINT "adventure_catalogue_activity_categories" CHECK (cardinality("adventure_catalogue"."activity_categories") <= 10),
	CONSTRAINT "adventure_catalogue_supervision_level" CHECK ("adventure_catalogue"."supervision_level" IN ('adult_nearby', 'adult_participates')),
	CONSTRAINT "adventure_catalogue_setting" CHECK ("adventure_catalogue"."setting" IN ('indoor', 'outdoor', 'either')),
	CONSTRAINT "adventure_catalogue_required_materials" CHECK (cardinality("adventure_catalogue"."required_materials") <= 20)
);
--> statement-breakpoint
CREATE TABLE "content_publications" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"content_key" text NOT NULL,
	"version" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"published_at" timestamp with time zone,
	"checksum" text NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "content_publications_content_key_version_key" UNIQUE("content_key","version"),
	CONSTRAINT "content_publications_content_key_format" CHECK ("content_publications"."content_key" ~ '^[a-z0-9]+([-_.][a-z0-9]+)*$'),
	CONSTRAINT "content_publications_version_semver" CHECK ("content_publications"."version" ~ '^[0-9]+\.[0-9]+\.[0-9]+$'),
	CONSTRAINT "content_publications_status" CHECK ("content_publications"."status" IN ('draft', 'published', 'withdrawn')),
	CONSTRAINT "content_publications_published_at" CHECK ("content_publications"."status" = 'draft' OR "content_publications"."published_at" IS NOT NULL),
	CONSTRAINT "content_publications_checksum_sha256" CHECK ("content_publications"."checksum" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "content_publications_created_by_present" CHECK (char_length("content_publications"."created_by") BETWEEN 1 AND 200)
);
--> statement-breakpoint
CREATE TABLE "adventure_completions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"session_id" uuid NOT NULL,
	"child_profile_id" uuid NOT NULL,
	"adventure_id" uuid NOT NULL,
	"completed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reward_key" text,
	CONSTRAINT "adventure_completions_session_id_key" UNIQUE("session_id"),
	CONSTRAINT "adventure_completions_reward_key_format" CHECK ("adventure_completions"."reward_key" IS NULL OR (char_length("adventure_completions"."reward_key") <= 64 AND "adventure_completions"."reward_key" ~ '^[a-z0-9]+([-_.][a-z0-9]+)*$'))
);
--> statement-breakpoint
CREATE TABLE "adventure_events" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "adventure_events_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"session_id" uuid NOT NULL,
	"sequence" integer NOT NULL,
	"event_type" text NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "adventure_events_session_sequence_key" UNIQUE("session_id","sequence"),
	CONSTRAINT "adventure_events_sequence_positive" CHECK ("adventure_events"."sequence" >= 1),
	CONSTRAINT "adventure_events_event_type_format" CHECK (char_length("adventure_events"."event_type") <= 64 AND "adventure_events"."event_type" ~ '^[a-z0-9]+([-_.][a-z0-9]+)*$'),
	CONSTRAINT "adventure_events_metadata_object" CHECK (jsonb_typeof("adventure_events"."metadata") = 'object'),
	CONSTRAINT "adventure_events_metadata_size" CHECK (octet_length("adventure_events"."metadata"::text) <= 2048)
);
--> statement-breakpoint
CREATE TABLE "adventure_sessions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"child_profile_id" uuid NOT NULL,
	"adventure_id" uuid NOT NULL,
	"content_version" text NOT NULL,
	"current_node_key" text NOT NULL,
	"state" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"session_version" integer DEFAULT 1 NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_activity_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "adventure_sessions_id_child_adventure_key" UNIQUE("id","child_profile_id","adventure_id"),
	CONSTRAINT "adventure_sessions_status" CHECK ("adventure_sessions"."status" IN ('active', 'paused', 'completed', 'abandoned', 'expired')),
	CONSTRAINT "adventure_sessions_version_positive" CHECK ("adventure_sessions"."session_version" >= 1),
	CONSTRAINT "adventure_sessions_completed_at" CHECK (("adventure_sessions"."status" = 'completed') = ("adventure_sessions"."completed_at" IS NOT NULL)),
	CONSTRAINT "adventure_sessions_state_object" CHECK (jsonb_typeof("adventure_sessions"."state") = 'object'),
	CONSTRAINT "adventure_sessions_expires_after_start" CHECK ("adventure_sessions"."expires_at" > "adventure_sessions"."started_at"),
	CONSTRAINT "adventure_sessions_current_node_key_length" CHECK (char_length("adventure_sessions"."current_node_key") BETWEEN 1 AND 128)
);
--> statement-breakpoint
ALTER TABLE "child_profiles" ADD CONSTRAINT "child_profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "adventure_catalogue" ADD CONSTRAINT "adventure_catalogue_publication_fk" FOREIGN KEY ("content_key","published_version") REFERENCES "public"."content_publications"("content_key","version") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "adventure_completions" ADD CONSTRAINT "adventure_completions_child_profile_id_child_profiles_id_fk" FOREIGN KEY ("child_profile_id") REFERENCES "public"."child_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "adventure_completions" ADD CONSTRAINT "adventure_completions_adventure_id_adventure_catalogue_id_fk" FOREIGN KEY ("adventure_id") REFERENCES "public"."adventure_catalogue"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "adventure_completions" ADD CONSTRAINT "adventure_completions_session_fk" FOREIGN KEY ("session_id","child_profile_id","adventure_id") REFERENCES "public"."adventure_sessions"("id","child_profile_id","adventure_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "adventure_events" ADD CONSTRAINT "adventure_events_session_id_adventure_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."adventure_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "adventure_sessions" ADD CONSTRAINT "adventure_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "adventure_sessions" ADD CONSTRAINT "adventure_sessions_adventure_id_adventure_catalogue_id_fk" FOREIGN KEY ("adventure_id") REFERENCES "public"."adventure_catalogue"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "adventure_sessions" ADD CONSTRAINT "adventure_sessions_child_profile_owner_fk" FOREIGN KEY ("child_profile_id","user_id") REFERENCES "public"."child_profiles"("id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "child_profiles_user_id_active_idx" ON "child_profiles" USING btree ("user_id") WHERE "child_profiles"."deleted_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_active_key" ON "users" USING btree ("email") WHERE "users"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "adventure_catalogue_status_idx" ON "adventure_catalogue" USING btree ("status");--> statement-breakpoint
CREATE INDEX "adventure_completions_child_completed_at_idx" ON "adventure_completions" USING btree ("child_profile_id","completed_at");--> statement-breakpoint
CREATE INDEX "adventure_sessions_child_status_idx" ON "adventure_sessions" USING btree ("child_profile_id","status");--> statement-breakpoint
CREATE INDEX "adventure_sessions_user_status_idx" ON "adventure_sessions" USING btree ("user_id","status");--> statement-breakpoint
CREATE INDEX "adventure_sessions_open_expires_at_idx" ON "adventure_sessions" USING btree ("expires_at") WHERE "adventure_sessions"."status" IN ('active', 'paused');