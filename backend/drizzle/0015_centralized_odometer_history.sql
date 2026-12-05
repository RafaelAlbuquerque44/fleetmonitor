-- Controle centralizado e histórico permanente de quilometragem (hodômetro)
CREATE TYPE "public"."odometer_operation_type" AS ENUM(
  'initial',
  'fuel',
  'trip_departure',
  'trip_return',
  'reading',
  'maintenance',
  'tire_installation',
  'tire_event',
  'correction'
);
--> statement-breakpoint
CREATE TABLE "historico_odometro" (
  "id" serial PRIMARY KEY NOT NULL,
  "company_id" integer NOT NULL,
  "vehicle_id" integer NOT NULL,
  "previous_odometer_km" integer NOT NULL,
  "new_odometer_km" integer NOT NULL,
  "operation_type" "odometer_operation_type" NOT NULL,
  "source_record_id" integer,
  "responsible_user" text NOT NULL,
  "justification" text,
  "recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "historico_odometro" ADD CONSTRAINT "historico_odometro_company_id_empresas_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "historico_odometro" ADD CONSTRAINT "odometer_history_company_vehicle_fk" FOREIGN KEY ("company_id","vehicle_id") REFERENCES "public"."veiculos"("company_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "odometer_history_company_vehicle_idx" ON "historico_odometro" USING btree ("company_id","vehicle_id","recorded_at");
--> statement-breakpoint
ALTER TABLE "historico_odometro" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "historico_odometro" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "historico_odometro_company_isolation" ON "historico_odometro"
  USING ("company_id" = NULLIF(current_setting('app.company_id', true), '')::integer)
  WITH CHECK ("company_id" = NULLIF(current_setting('app.company_id', true), '')::integer);
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fleetmonitor_app') THEN
    GRANT SELECT, INSERT ON "historico_odometro" TO fleetmonitor_app;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO fleetmonitor_app;
  END IF;
END $$;
