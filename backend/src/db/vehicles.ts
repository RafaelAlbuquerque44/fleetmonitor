import { and, count, eq, ilike, or, sql } from "drizzle-orm";
import { drivers, maintenanceRecords, odometerHistory, vehicles } from "./schema";
import { withTenantTransaction } from "./tenant";
import type { VehicleInput, VehicleListQuery } from "../routes/vehicles.validation";

export async function listCompanyVehicles(companyId: number, query: VehicleListQuery) {
  return withTenantTransaction(companyId, async (transaction) => {
    const filteredBy = and(
      eq(vehicles.companyId, companyId),
      query.status ? eq(vehicles.status, query.status) : undefined,
      query.query.length === 0
        ? undefined
        : or(
            ilike(vehicles.plate, `%${query.query}%`),
            ilike(vehicles.chassisNumber, `%${query.query}%`),
            ilike(vehicles.make, `%${query.query}%`),
            ilike(vehicles.model, `%${query.query}%`),
            sql`${vehicles.year}::text ILIKE ${`%${query.query}%`}`,
          ),
    );

    const [items, [filteredCount], statusRows] = await Promise.all([
      transaction
        .select({
          id: vehicles.id,
          plate: vehicles.plate,
          chassisNumber: vehicles.chassisNumber,
          make: vehicles.make,
          model: vehicles.model,
          year: vehicles.year,
          status: vehicles.status,
          currentOdometerKm: vehicles.currentOdometerKm,
          fuelBalanceMl: vehicles.fuelBalanceMl,
          averageConsumptionKmpl: vehicles.averageConsumptionKmpl,
        })
        .from(vehicles)
        .where(filteredBy)
        .orderBy(vehicles.plate)
        .limit(query.pageSize)
        .offset(query.offset),
      transaction
        .select({ total: count() })
        .from(vehicles)
        .where(filteredBy),
      transaction
        .select({ status: vehicles.status, total: count() })
        .from(vehicles)
        .where(eq(vehicles.companyId, companyId))
        .groupBy(vehicles.status),
    ]);

    const statusCounts = {
      operational: 0,
      in_operation: 0,
      stopped: 0,
      maintenance: 0,
      waiting_part: 0,
      waiting_service: 0,
      maintenance_completed: 0,
      inactive: 0,
    };
    for (const row of statusRows) {
      statusCounts[row.status] = row.total;
    }

    return {
      items,
      totalItems: filteredCount?.total ?? 0,
      statusCounts,
    };
  });
}

export async function getCompanyVehicle(companyId: number, vehicleId: number) {
  return withTenantTransaction(companyId, async (transaction) => {
    const [vehicle] = await transaction
      .select({
        id: vehicles.id,
        plate: vehicles.plate,
        chassisNumber: vehicles.chassisNumber,
        make: vehicles.make,
        model: vehicles.model,
        year: vehicles.year,
        status: vehicles.status,
        currentOdometerKm: vehicles.currentOdometerKm,
        fuelBalanceMl: vehicles.fuelBalanceMl,
        averageConsumptionKmpl: vehicles.averageConsumptionKmpl,
      })
      .from(vehicles)
      .where(and(eq(vehicles.id, vehicleId), eq(vehicles.companyId, companyId)))
      .limit(1);
    return vehicle ?? null;
  });
}

export async function createCompanyVehicle(
  companyId: number,
  input: VehicleInput,
  responsibleUser = "sistema",
) {
  return withTenantTransaction(companyId, async (transaction) => {
    const { initialOdometerKm, ...vehicleFields } = input;
    const startingOdometerKm = initialOdometerKm ?? 0;

    const [vehicle] = await transaction
      .insert(vehicles)
      .values({
        ...vehicleFields,
        companyId,
        currentOdometerKm: startingOdometerKm,
        averageConsumptionKmpl: input.averageConsumptionKmpl ?? 10,
      })
      .returning({
        id: vehicles.id,
        plate: vehicles.plate,
        chassisNumber: vehicles.chassisNumber,
        make: vehicles.make,
        model: vehicles.model,
        year: vehicles.year,
        status: vehicles.status,
        currentOdometerKm: vehicles.currentOdometerKm,
        fuelBalanceMl: vehicles.fuelBalanceMl,
        averageConsumptionKmpl: vehicles.averageConsumptionKmpl,
      });
    if (!vehicle) {
      throw new Error("Vehicle insert returned no row");
    }

    // Registra a quilometragem inicial no histórico permanente do hodômetro
    await transaction.insert(odometerHistory).values({
      companyId,
      vehicleId: vehicle.id,
      previousOdometerKm: 0,
      newOdometerKm: startingOdometerKm,
      operationType: "initial",
      sourceRecordId: vehicle.id,
      responsibleUser,
      justification: "Quilometragem inicial informada no cadastro do veículo.",
    });

    return vehicle;
  });
}

export async function updateCompanyVehicle(
  companyId: number,
  vehicleId: number,
  input: VehicleInput,
) {
  return withTenantTransaction(companyId, async (transaction) => {
    // Proteção obrigatória: nunca permitir alteração manual do hodômetro via edição de cadastro
    const { initialOdometerKm: _ignoredOdometer, ...editableFields } = input;
    const [vehicle] = await transaction
      .update(vehicles)
      .set(editableFields)
      .where(and(eq(vehicles.id, vehicleId), eq(vehicles.companyId, companyId)))
      .returning({
        id: vehicles.id,
        plate: vehicles.plate,
        chassisNumber: vehicles.chassisNumber,
        make: vehicles.make,
        model: vehicles.model,
        year: vehicles.year,
        status: vehicles.status,
        currentOdometerKm: vehicles.currentOdometerKm,
        fuelBalanceMl: vehicles.fuelBalanceMl,
        averageConsumptionKmpl: vehicles.averageConsumptionKmpl,
      });
    return vehicle ?? null;
  });
}

export async function deleteCompanyVehicle(companyId: number, vehicleId: number) {
  return withTenantTransaction(companyId, async (transaction) => {
    const [vehicle] = await transaction
      .delete(vehicles)
      .where(and(eq(vehicles.id, vehicleId), eq(vehicles.companyId, companyId)))
      .returning({ id: vehicles.id });
    return vehicle ?? null;
  });
}

export async function getCompanyFleetStatusRows(companyId: number) {
  return withTenantTransaction(companyId, async (transaction) => {
    const [vehicleStatusRows, driverStatusRows, downtime] = await Promise.all([
      transaction
        .select({ status: vehicles.status, total: count() })
        .from(vehicles)
        .where(eq(vehicles.companyId, companyId))
        .groupBy(vehicles.status),
      transaction
        .select({ status: drivers.status, total: count() })
        .from(drivers)
        .where(eq(drivers.companyId, companyId))
        .groupBy(drivers.status),
      transaction
        .select({
          averageHours: sql<number>`coalesce(avg(greatest(0, extract(epoch from (coalesce(${maintenanceRecords.completedAt}, now()) - (${maintenanceRecords.occurredAt}::timestamp at time zone 'UTC'))) / 3600)), 0)::double precision`,
        })
        .from(maintenanceRecords)
        .where(eq(maintenanceRecords.companyId, companyId)),
    ]);
    return {
      vehicleStatusRows,
      driverStatusRows,
      averageDowntimeHours: downtime[0]?.averageHours ?? 0,
    };
  });
}
