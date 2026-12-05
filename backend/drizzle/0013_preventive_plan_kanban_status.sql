CREATE TYPE "public"."preventive_plan_status" AS ENUM('scheduled', 'in_workshop', 'completed');--> statement-breakpoint
ALTER TABLE "planos_manutencao_km" ADD COLUMN "status" "preventive_plan_status" DEFAULT 'scheduled' NOT NULL;--> statement-breakpoint
ALTER TABLE "planos_manutencao_km" ADD COLUMN "completed_at" date;
