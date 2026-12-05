import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

if (!process.env.TEST_DATABASE_URL) {
  throw new Error("TEST_DATABASE_URL must point to a dedicated PostgreSQL test database");
}
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.DATABASE_POOL_MAX = "1";

const [{ db }, { withTenantTransaction }, { listPreventiveMaintenance }, schema, { eq }] = await Promise.all([
  import("../src/db"),
  import("../src/db/tenant"),
  import("../src/db/preventive-maintenance"),
  import("../src/db/schema"),
  import("drizzle-orm"),
]);

const suffix = randomUUID();
const [company] = await db.insert(schema.companies).values({ name: `odometer-${suffix}` }).returning();
assert.ok(company);
const [vehicleWithData, emptyVehicle] = await withTenantTransaction(company.id, (tx) =>
  tx.insert(schema.vehicles).values([
    { companyId: company.id, plate: "TST1A01", make: "Teste", model: "Com dados", year: 2020 },
    { companyId: company.id, plate: "TST1A02", make: "Teste", model: "Sem dados", year: 2020 },
  ]).returning(),
);
assert.ok(vehicleWithData && emptyVehicle);
await withTenantTransaction(company.id, async (tx) => {
  const [driver] = await tx.insert(schema.drivers).values({
    companyId: company.id,
    fullName: "Motorista teste",
    cpf: "12345678901",
    licenseNumber: "12345678901",
    licenseCategory: "B",
    licenseExpiresAt: "2030-01-01",
  }).returning();
  assert.ok(driver);
  const common = { companyId: company.id, vehicleId: vehicleWithData.id, occurredAt: "2026-01-01" };
  await tx.insert(schema.odometerReadings).values({ ...common, driverId: driver.id, odometerKm: 100 });
  await tx.insert(schema.fuelRecords).values({
    ...common, driverId: driver.id, odometerKm: 200, litersMilliliters: 1000, amountCents: 500, route: "Teste",
  });
  const [tire] = await tx.insert(schema.tires).values({
    companyId: company.id, vehicleId: vehicleWithData.id, position: "Dianteiro", brand: "Teste",
    installedAt: common.occurredAt, installedOdometerKm: 0,
  }).returning();
  assert.ok(tire);
  await tx.insert(schema.tireEvents).values({
    ...common, tireId: tire.id, type: "inspection", description: "Teste", odometerKm: 400,
  });
  await tx.insert(schema.vehicleServices).values({ ...common, serviceType: "washing", odometerKm: 300 });
});

const result = await listPreventiveMaintenance(company.id);
assert.equal(result.vehicles.find((vehicle) => vehicle.id === vehicleWithData.id)?.currentOdometerKm, 400);
assert.equal(result.vehicles.find((vehicle) => vehicle.id === emptyVehicle.id)?.currentOdometerKm, null);
for (const [table, expected] of [
  [schema.tireEvents, 300],
  [schema.vehicleServices, 200],
  [schema.fuelRecords, 100],
  [schema.odometerReadings, null],
] as const) {
  await withTenantTransaction(company.id, (tx) => tx.delete(table).where(eq(table.companyId, company.id)));
  const updated = await listPreventiveMaintenance(company.id);
  assert.equal(updated.vehicles.find((vehicle) => vehicle.id === vehicleWithData.id)?.currentOdometerKm, expected);
}
const [otherCompany] = await db.insert(schema.companies).values({ name: `odometer-other-${suffix}` }).returning();
assert.ok(otherCompany);
assert.deepEqual((await listPreventiveMaintenance(otherCompany.id)).vehicles, []);
console.log("Preventive odometer aggregation passed.");
process.exit(0);
