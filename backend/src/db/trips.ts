import { and, desc, eq } from "drizzle-orm";
import { drivers, odometerReadings, trips, vehicles } from "./schema";
import { withTenantTransaction } from "./tenant";
import { syncVehicleOdometerInTx } from "./odometer";
import type { TripDepartureInput, TripReturnInput } from "../routes/trips.validation";

export type TripRecordWithDetails = {
  id: number;
  companyId: number;
  vehicleId: number;
  vehiclePlate: string;
  vehicleModel: string;
  driverId: number;
  driverName: string;
  departureAt: string;
  departureKm: number;
  destination: string;
  reason: string;
  checklistStatus: "ok" | "with_issues";
  departureNotes: string | null;
  returnAt: string | null;
  returnKm: number | null;
  distanceKm: number | null;
  fuelConsumedMl: number | null;
  fuelDeducted: boolean;
  returnNotes: string | null;
  issuesIdentified: string | null;
  status: "in_progress" | "completed" | "cancelled";
  createdAt: string;
};

export async function listCompanyTrips(companyId: number): Promise<TripRecordWithDetails[]> {
  return withTenantTransaction(companyId, async (tx) => {
    const rows = await tx
      .select({
        id: trips.id,
        companyId: trips.companyId,
        vehicleId: trips.vehicleId,
        vehiclePlate: vehicles.plate,
        vehicleMake: vehicles.make,
        vehicleModel: vehicles.model,
        driverId: trips.driverId,
        driverName: drivers.fullName,
        departureAt: trips.departureAt,
        departureKm: trips.departureKm,
        destination: trips.destination,
        reason: trips.reason,
        checklistStatus: trips.checklistStatus,
        departureNotes: trips.departureNotes,
        returnAt: trips.returnAt,
        returnKm: trips.returnKm,
        distanceKm: trips.distanceKm,
        fuelConsumedMl: trips.fuelConsumedMl,
        fuelDeducted: trips.fuelDeducted,
        returnNotes: trips.returnNotes,
        issuesIdentified: trips.issuesIdentified,
        status: trips.status,
        createdAt: trips.createdAt,
      })
      .from(trips)
      .innerJoin(vehicles, and(eq(trips.vehicleId, vehicles.id), eq(trips.companyId, vehicles.companyId)))
      .innerJoin(drivers, and(eq(trips.driverId, drivers.id), eq(trips.companyId, drivers.companyId)))
      .where(eq(trips.companyId, companyId))
      .orderBy(desc(trips.id));

    return rows.map(({ vehicleMake, ...r }) => ({
      ...r,
      vehicleModel: `${vehicleMake} ${r.vehicleModel}`,
      createdAt: r.createdAt.toISOString(),
    }));
  });
}

export async function createCompanyTrip(
  companyId: number,
  input: TripDepartureInput,
  responsibleUser = "sistema",
): Promise<
  | { kind: "ok"; id: number }
  | { kind: "vehicle-not-found" }
  | { kind: "driver-not-found" }
  | { kind: "vehicle-busy" }
  | { kind: "odometer-below-current"; currentOdometerKm: number }
> {
  return withTenantTransaction(companyId, async (tx) => {
    const [vehicle] = await tx
      .select({
        id: vehicles.id,
        status: vehicles.status,
        currentOdometerKm: vehicles.currentOdometerKm,
      })
      .from(vehicles)
      .where(and(eq(vehicles.id, input.vehicleId), eq(vehicles.companyId, companyId)))
      .for("update")
      .limit(1);

    if (!vehicle) return { kind: "vehicle-not-found" };
    if (
      vehicle.status !== "operational" &&
      vehicle.status !== "stopped" &&
      vehicle.status !== "maintenance_completed"
    ) {
      return { kind: "vehicle-busy" };
    }
    if (input.departureKm < vehicle.currentOdometerKm) {
      return { kind: "odometer-below-current", currentOdometerKm: vehicle.currentOdometerKm };
    }

    const [driver] = await tx
      .select({ id: drivers.id })
      .from(drivers)
      .where(and(
        eq(drivers.id, input.driverId),
        eq(drivers.companyId, companyId),
        eq(drivers.status, "active"),
      ))
      .limit(1);

    if (!driver) return { kind: "driver-not-found" };

    const [inserted] = await tx
      .insert(trips)
      .values({
        companyId,
        vehicleId: input.vehicleId,
        driverId: input.driverId,
        departureAt: input.departureAt,
        departureKm: input.departureKm,
        destination: input.destination,
        reason: input.reason,
        checklistStatus: input.checklistStatus,
        departureNotes: input.departureNotes ?? null,
        status: "in_progress",
      })
      .returning({ id: trips.id });

    await tx
      .update(vehicles)
      .set({ status: "in_operation" })
      .where(and(eq(vehicles.id, input.vehicleId), eq(vehicles.companyId, companyId)));

    await syncVehicleOdometerInTx(tx, {
      companyId,
      vehicleId: input.vehicleId,
      newOdometerKm: input.departureKm,
      operationType: "trip_departure",
      sourceRecordId: inserted!.id,
      responsibleUser,
    });

    return { kind: "ok", id: inserted!.id };
  });
}

export async function completeCompanyTrip(
  companyId: number,
  tripId: number,
  input: TripReturnInput,
  responsibleUser = "sistema",
): Promise<
  | { kind: "ok"; distanceKm: number; fuelConsumedMl: number; remainingFuelBalanceMl: number }
  | { kind: "trip-not-found" }
  | { kind: "already-completed" }
  | { kind: "not-in-progress" }
  | { kind: "invalid-km" }
  | { kind: "invalid-return-date" }
> {
  return withTenantTransaction(companyId, async (tx) => {
    const [trip] = await tx
      .select()
      .from(trips)
      .where(and(eq(trips.id, tripId), eq(trips.companyId, companyId)))
      .for("update")
      .limit(1);

    if (!trip) return { kind: "trip-not-found" };
    if (trip.status === "completed" || trip.fuelDeducted) return { kind: "already-completed" };
    if (trip.status !== "in_progress") return { kind: "not-in-progress" };
    if (input.returnKm < trip.departureKm) return { kind: "invalid-km" };
    if (new Date(input.returnAt).getTime() < new Date(trip.departureAt).getTime()) {
      return { kind: "invalid-return-date" };
    }

    const [vehicle] = await tx
      .select({
        id: vehicles.id,
        status: vehicles.status,
        currentOdometerKm: vehicles.currentOdometerKm,
        fuelBalanceMl: vehicles.fuelBalanceMl,
        averageConsumptionKmpl: vehicles.averageConsumptionKmpl,
      })
      .from(vehicles)
      .where(and(eq(vehicles.id, trip.vehicleId), eq(vehicles.companyId, companyId)))
      .for("update")
      .limit(1);

    const distanceKm = input.returnKm - trip.departureKm;
    const effectiveKmpl = vehicle && vehicle.averageConsumptionKmpl > 0 ? vehicle.averageConsumptionKmpl : 10;
    const fuelConsumedMl = distanceKm > 0 ? Math.round((distanceKm / effectiveKmpl) * 1000) : 0;
    const remainingFuelBalanceMl = Math.max(0, (vehicle?.fuelBalanceMl ?? 0) - fuelConsumedMl);
    const nextOdometerKm = Math.max(vehicle?.currentOdometerKm ?? 0, input.returnKm);
    const returnDateIso = new Date(input.returnAt).toISOString().slice(0, 10);

    await tx
      .update(trips)
      .set({
        returnAt: input.returnAt,
        returnKm: input.returnKm,
        distanceKm,
        fuelConsumedMl,
        fuelDeducted: true,
        returnNotes: input.returnNotes ?? null,
        issuesIdentified: input.issuesIdentified ?? null,
        status: "completed",
      })
      .where(and(eq(trips.id, tripId), eq(trips.companyId, companyId)));

    // Atualiza saldo de combustível e libera status se ainda em operação
    if (vehicle) {
      await tx
        .update(vehicles)
        .set({
          fuelBalanceMl: remainingFuelBalanceMl,
          ...(vehicle.status === "in_operation" ? { status: "operational" as const } : {}),
        })
        .where(and(eq(vehicles.id, trip.vehicleId), eq(vehicles.companyId, companyId)));
    }

    // Atualiza hodômetro central e grava no histórico permanente sem duplicidade
    await syncVehicleOdometerInTx(tx, {
      companyId,
      vehicleId: trip.vehicleId,
      newOdometerKm: nextOdometerKm,
      operationType: "trip_return",
      sourceRecordId: tripId,
      responsibleUser,
    });

    // Grava leitura de odômetro uma única vez
    await tx.insert(odometerReadings).values({
      companyId,
      vehicleId: trip.vehicleId,
      driverId: trip.driverId,
      occurredAt: returnDateIso,
      odometerKm: input.returnKm,
      distanceKm,
    });

    return { kind: "ok", distanceKm, fuelConsumedMl, remainingFuelBalanceMl };
  });
}

export async function cancelCompanyTrip(
  companyId: number,
  tripId: number,
): Promise<{ kind: "ok" } | { kind: "trip-not-found" } | { kind: "not-in-progress" }> {
  return withTenantTransaction(companyId, async (tx) => {
    const [trip] = await tx
      .select({
        id: trips.id,
        vehicleId: trips.vehicleId,
        status: trips.status,
      })
      .from(trips)
      .where(and(eq(trips.id, tripId), eq(trips.companyId, companyId)))
      .for("update")
      .limit(1);

    if (!trip) return { kind: "trip-not-found" };
    if (trip.status !== "in_progress") return { kind: "not-in-progress" };

    await tx
      .update(trips)
      .set({ status: "cancelled" })
      .where(and(eq(trips.id, tripId), eq(trips.companyId, companyId)));

    await tx
      .update(vehicles)
      .set({ status: "operational" })
      .where(and(
        eq(vehicles.id, trip.vehicleId),
        eq(vehicles.companyId, companyId),
        eq(vehicles.status, "in_operation"),
      ));

    return { kind: "ok" };
  });
}
