ALTER TABLE "veiculos" ADD COLUMN "current_odometer_km" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "veiculos" ADD COLUMN "fuel_balance_ml" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "veiculos" ADD COLUMN "average_consumption_kmpl" double precision DEFAULT 10 NOT NULL;--> statement-breakpoint
ALTER TABLE "viagens_operacionais" ADD COLUMN "fuel_consumed_ml" integer;--> statement-breakpoint
ALTER TABLE "viagens_operacionais" ADD COLUMN "fuel_deducted" boolean DEFAULT false NOT NULL;
