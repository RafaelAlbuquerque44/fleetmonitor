-- Expansão do ciclo de vida de pneus e histórico permanente de eventos
ALTER TYPE "public"."tire_event_type" ADD VALUE IF NOT EXISTS 'calibration';
--> statement-breakpoint
ALTER TYPE "public"."tire_event_type" ADD VALUE IF NOT EXISTS 'repair';
--> statement-breakpoint
ALTER TYPE "public"."tire_event_type" ADD VALUE IF NOT EXISTS 'retread';
--> statement-breakpoint
ALTER TYPE "public"."tire_event_type" ADD VALUE IF NOT EXISTS 'removal';
--> statement-breakpoint
ALTER TYPE "public"."tire_event_type" ADD VALUE IF NOT EXISTS 'discard';
--> statement-breakpoint
ALTER TABLE "pneus" ADD COLUMN IF NOT EXISTS "model" text;
--> statement-breakpoint
ALTER TABLE "pneus" ADD COLUMN IF NOT EXISTS "size" text;
--> statement-breakpoint
ALTER TABLE "pneus" ADD COLUMN IF NOT EXISTS "serial_code" text;
--> statement-breakpoint
ALTER TABLE "pneus" ADD COLUMN IF NOT EXISTS "expected_life_km" integer DEFAULT 60000 NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "tires_active_serial_unique" ON "pneus" USING btree ("company_id", "serial_code") WHERE ("removed_at" IS NULL AND "serial_code" IS NOT NULL);
--> statement-breakpoint
ALTER TABLE "eventos_pneus" ADD COLUMN IF NOT EXISTS "position" text;
