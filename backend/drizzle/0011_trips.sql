CREATE TYPE "public"."trip_status" AS ENUM('in_progress', 'completed', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."trip_checklist_status" AS ENUM('ok', 'with_issues');--> statement-breakpoint
CREATE TABLE "viagens_operacionais" (
	"id" serial PRIMARY KEY NOT NULL,
	"company_id" integer NOT NULL,
	"vehicle_id" integer NOT NULL,
	"driver_id" integer NOT NULL,
	"departure_at" text NOT NULL,
	"departure_km" integer NOT NULL,
	"destination" text NOT NULL,
	"reason" text NOT NULL,
	"checklist_status" "trip_checklist_status" DEFAULT 'ok' NOT NULL,
	"departure_notes" text,
	"return_at" text,
	"return_km" integer,
	"distance_km" integer,
	"return_notes" text,
	"issues_identified" text,
	"status" "trip_status" DEFAULT 'in_progress' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "viagens_operacionais" ADD CONSTRAINT "viagens_operacionais_company_id_empresas_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "viagens_operacionais" ADD CONSTRAINT "trips_company_vehicle_fk" FOREIGN KEY ("company_id","vehicle_id") REFERENCES "public"."veiculos"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "viagens_operacionais" ADD CONSTRAINT "trips_company_driver_fk" FOREIGN KEY ("company_id","driver_id") REFERENCES "public"."motoristas"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "trips_company_status_idx" ON "viagens_operacionais" USING btree ("company_id","status");--> statement-breakpoint
CREATE INDEX "trips_company_vehicle_idx" ON "viagens_operacionais" USING btree ("company_id","vehicle_id");--> statement-breakpoint
CREATE INDEX "trips_company_driver_idx" ON "viagens_operacionais" USING btree ("company_id","driver_id");--> statement-breakpoint
ALTER TABLE "viagens_operacionais" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "viagens_operacionais" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "viagens_operacionais_company_isolation" ON "viagens_operacionais"
  USING ("company_id" = NULLIF(current_setting('app.company_id', true), '')::integer)
  WITH CHECK ("company_id" = NULLIF(current_setting('app.company_id', true), '')::integer);
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fleetmonitor_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "viagens_operacionais" TO fleetmonitor_app;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO fleetmonitor_app;
  END IF;
END $$;
