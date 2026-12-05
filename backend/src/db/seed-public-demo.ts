import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "./index";
import {
  authUsers,
  companies,
  preventiveMaintenancePlans,
  preventiveMaintenanceServiceTypes,
  vehicles,
} from "./schema";

if (process.env.NODE_ENV !== "production") {
  throw new Error("Public demo provisioning is only available in production");
}
if (process.env.PUBLIC_DEMO_SEED_ENABLED !== "true") {
  throw new Error("Set PUBLIC_DEMO_SEED_ENABLED=true to provision the public demo");
}

const email = process.env.PUBLIC_DEMO_EMAIL?.trim().toLowerCase();
const password = process.env.PUBLIC_DEMO_PASSWORD;
const companyName = process.env.PUBLIC_DEMO_COMPANY_NAME?.trim();

if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
  throw new Error("Set PUBLIC_DEMO_EMAIL to a valid email address");
}
if (!password || password.length < 32) {
  throw new Error(
    "Set PUBLIC_DEMO_PASSWORD to a randomly generated password of at least 32 characters",
  );
}
if (!companyName) {
  throw new Error("Set PUBLIC_DEMO_COMPANY_NAME to a non-empty, dedicated company name");
}

const passwordHash = await Bun.password.hash(password);
const preventivePlanExamples: {
  plate: string;
  serviceType: (typeof preventiveMaintenanceServiceTypes)[number];
  dueInDays: number;
}[] = [
  { plate: "TRK1A01", serviceType: "oil_change", dueInDays: 12 },
  { plate: "TRK1A02", serviceType: "brake_pads", dueInDays: -4 },
  { plate: "TRK1A03", serviceType: "general_inspection", dueInDays: 30 },
  { plate: "TRK1A04", serviceType: "cooling_system", dueInDays: 45 },
  { plate: "DFM2B34", serviceType: "air_filter", dueInDays: 0 },
  { plate: "FLE3C45", serviceType: "fuel_filter", dueInDays: 35 },
  { plate: "GHT4D56", serviceType: "oil_change", dueInDays: 18 },
  { plate: "JKL5E67", serviceType: "tire_rotation", dueInDays: 7 },
  { plate: "MNP6F78", serviceType: "transmission_oil", dueInDays: -9 },
  { plate: "QRS7G89", serviceType: "brake_pads", dueInDays: 14 },
  { plate: "PLT8H90", serviceType: "general_inspection", dueInDays: 21 },
  { plate: "RTU9J12", serviceType: "cooling_system", dueInDays: 10 },
  { plate: "VWX0K34", serviceType: "air_filter", dueInDays: 50 },
  { plate: "YZA1L56", serviceType: "transmission_oil", dueInDays: -2 },
];
function dateDaysFromNow(days: number) {
  const date = new Date();
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

const demoVehicles = [
  { plate: "TRK1A01", make: "Volkswagen", model: "Delivery 11.180", year: 2023, status: "operational" as const },
  { plate: "TRK1A02", make: "Mercedes-Benz", model: "Atego 1719", year: 2022, status: "operational" as const },
  { plate: "TRK1A03", make: "Volvo", model: "VM 270", year: 2021, status: "maintenance" as const },
  { plate: "TRK1A04", make: "Scania", model: "P 280", year: 2020, status: "inactive" as const },
  { plate: "DFM2B34", make: "Volkswagen", model: "Constellation 24.280", year: 2022, status: "operational" as const },
  { plate: "FLE3C45", make: "Mercedes-Benz", model: "Actros 2651", year: 2023, status: "operational" as const },
  { plate: "GHT4D56", make: "Volvo", model: "FH 540", year: 2021, status: "operational" as const },
  { plate: "JKL5E67", make: "Scania", model: "R 450", year: 2024, status: "operational" as const },
  { plate: "MNP6F78", make: "DAF", model: "XF 480", year: 2022, status: "maintenance" as const },
  { plate: "QRS7G89", make: "Iveco", model: "Tector 24-280", year: 2020, status: "inactive" as const },
  { plate: "PLT8H90", make: "Volvo", model: "FM 460", year: 2023, status: "operational" as const },
  { plate: "RTU9J12", make: "Scania", model: "G 410", year: 2021, status: "maintenance" as const },
  { plate: "VWX0K34", make: "Mercedes-Benz", model: "Accelo 1016", year: 2022, status: "operational" as const },
  { plate: "YZA1L56", make: "Iveco", model: "Daily 70C17", year: 2023, status: "maintenance" as const },
];
const legacyDemoPlates = [
  "FMO1N01",
  "FMO1N02",
  "FMO1N03",
  "FMO1N04",
  "FMO1N05",
  "FMO1N06",
  "FMO1N07",
  "FMO1N08",
  "FMO1N09",
  "FMO1N10",
];

try {
  await db.transaction(async (tx) => {
    const [company] = await tx
      .insert(companies)
      .values({ name: companyName })
      .onConflictDoUpdate({
        target: companies.name,
        set: { name: companyName },
      })
      .returning({ id: companies.id });

    if (!company) {
      throw new Error("Public demo company upsert returned no row");
    }

    await tx.execute(
      sql`select set_config('app.company_id', ${String(company.id)}, true)`,
    );

    const [existingUser] = await tx
      .select({
        id: authUsers.id,
        companyId: authUsers.companyId,
      })
      .from(authUsers)
      .where(eq(authUsers.email, email))
      .limit(1);

    if (existingUser && existingUser.companyId !== company.id) {
      throw new Error(
        "PUBLIC_DEMO_EMAIL already belongs to a user outside the dedicated demo company",
      );
    }

    await tx
      .delete(vehicles)
      .where(
        and(
          eq(vehicles.companyId, company.id),
          inArray(vehicles.plate, legacyDemoPlates),
        ),
      );

    await tx
      .insert(vehicles)
      .values(demoVehicles.map((vehicle) => ({ ...vehicle, companyId: company.id })))
      .onConflictDoUpdate({
        target: [vehicles.companyId, vehicles.plate],
        set: {
          make: sql`excluded.make`,
          model: sql`excluded.model`,
          year: sql`excluded.year`,
          status: sql`excluded.status`,
        },
      });

    const companyVehicles = await tx
      .select({ id: vehicles.id, plate: vehicles.plate })
      .from(vehicles)
      .where(eq(vehicles.companyId, company.id));
    const vehicleIds = new Map(companyVehicles.map((vehicle) => [vehicle.plate, vehicle.id]));
    const preventivePlans = preventivePlanExamples.map((plan) => {
      const vehicleId = vehicleIds.get(plan.plate);
      if (vehicleId === undefined) throw new Error(`Unknown public demo vehicle ${plan.plate}`);
      return {
        companyId: company.id,
        vehicleId,
        serviceType: plan.serviceType,
        nextServiceAt: dateDaysFromNow(plan.dueInDays),
      };
    });
    await tx
      .insert(preventiveMaintenancePlans)
      .values(preventivePlans)
      .onConflictDoUpdate({
        target: [
          preventiveMaintenancePlans.companyId,
          preventiveMaintenancePlans.vehicleId,
          preventiveMaintenancePlans.serviceType,
        ],
        set: {
          nextServiceAt: sql`excluded.next_service_at`,
          active: true,
        },
      });

    if (existingUser) {
      await tx
        .update(authUsers)
        .set({ passwordHash, companyName, readOnly: false })
        .where(eq(authUsers.id, existingUser.id));
    } else {
      await tx.insert(authUsers).values({
        email,
        companyId: company.id,
        companyName,
        passwordHash,
        readOnly: false,
      });
    }
  });
} finally {
  await db.$client.end();
}

console.log(`Public demo provisioned with 14 vehicles and preventive maintenance examples for ${email}`);
