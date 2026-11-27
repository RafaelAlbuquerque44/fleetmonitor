ALTER TYPE "public"."maintenance_service_type" ADD VALUE 'air_filter' BEFORE 'washing';--> statement-breakpoint
ALTER TYPE "public"."maintenance_service_type" ADD VALUE 'fuel_filter' BEFORE 'washing';--> statement-breakpoint
ALTER TYPE "public"."maintenance_service_type" ADD VALUE 'cooling_system' BEFORE 'washing';--> statement-breakpoint
ALTER TYPE "public"."maintenance_service_type" ADD VALUE 'transmission_oil' BEFORE 'washing';--> statement-breakpoint
ALTER TYPE "public"."maintenance_service_type" ADD VALUE 'general_inspection' BEFORE 'washing';--> statement-breakpoint
ALTER TYPE "public"."maintenance_service_type" ADD VALUE 'tire_rotation' BEFORE 'washing';--> statement-breakpoint
ALTER TABLE "planos_manutencao_km" ALTER COLUMN "interval_km" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "planos_manutencao_km" ALTER COLUMN "last_service_odometer_km" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "servicos_frota" ALTER COLUMN "odometer_km" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "planos_manutencao_km" ADD COLUMN "next_service_at" date DEFAULT CURRENT_DATE NOT NULL;