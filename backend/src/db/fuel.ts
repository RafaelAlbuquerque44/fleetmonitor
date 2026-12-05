import { and, asc, desc, eq, sql } from "drizzle-orm";
import { drivers, fuelRecords, trips, vehicles } from "./schema";
import { withTenantTransaction } from "./tenant";
import { syncVehicleOdometerInTx } from "./odometer";
import type { FuelRecordInput } from "../routes/fleet-records.validation";

export const MIN_REALISTIC_KMPL = 0.5;
export const MAX_REALISTIC_KMPL = 50;

export function sanitizeConsumptionKmpl(rawKmpl: number | null): number | null {
  if (rawKmpl === null || !Number.isFinite(rawKmpl)) return null;
  if (rawKmpl < MIN_REALISTIC_KMPL || rawKmpl > MAX_REALISTIC_KMPL) return null;
  return Math.round(rawKmpl * 100) / 100;
}

export type VehicleFuelBalanceSummary = {
  vehicleId: number;
  vehiclePlate: string;
  vehicleModel: string;
  currentOdometerKm: number;
  fuelBalanceMl: number;
  fuelBalanceLiters: number;
  averageConsumptionKmpl: number;
  totalFueledLiters: number;
  totalConsumedLiters: number;
  totalTripDistanceKm: number;
  totalSpentCents: number;
  realEfficiencyKmpl: number | null;
  costPerKmCents: number | null;
  completedTripsCount: number;
  fuelRecordsCount: number;
};

export type FleetFuelSummary = {
  fleetAverageKmpl: number | null;
  totalFueledLiters: number;
  totalConsumedLiters: number;
  totalFuelBalanceLiters: number;
  totalSpentCents: number;
  averagePricePerLiterCents: number | null;
  vehicles: VehicleFuelBalanceSummary[];
};

export async function listCompanyFuelRecords(companyId: number) {
  return withTenantTransaction(companyId, async (transaction) => {
    const records = await transaction
      .select({
        id: fuelRecords.id,
        vehicleId: fuelRecords.vehicleId,
        vehiclePlate: vehicles.plate,
        driverName: drivers.fullName,
        litersMilliliters: fuelRecords.litersMilliliters,
        amountCents: fuelRecords.amountCents,
        occurredAt: fuelRecords.occurredAt,
        odometerKm: fuelRecords.odometerKm,
        station: fuelRecords.station,
        route: fuelRecords.route,
      })
      .from(fuelRecords)
      .innerJoin(
        vehicles,
        and(eq(vehicles.companyId, companyId), eq(vehicles.id, fuelRecords.vehicleId)),
      )
      .innerJoin(
        drivers,
        and(eq(drivers.companyId, companyId), eq(drivers.id, fuelRecords.driverId)),
      )
      .where(eq(fuelRecords.companyId, companyId))
      .orderBy(asc(fuelRecords.vehicleId), asc(fuelRecords.odometerKm), asc(fuelRecords.id));

    const previousOdometer = new Map<number, number>();
    const historicalAverages = new Map<number, { totalDistance: number; totalLiters: number }>();
    const enriched = records.map((record) => {
      const previous = previousOdometer.get(record.vehicleId);
      const history = historicalAverages.get(record.vehicleId) ?? { totalDistance: 0, totalLiters: 0 };
      const liters = record.litersMilliliters / 1000;
      const rawKmpl =
        previous === undefined || record.odometerKm <= previous || liters <= 0
          ? null
          : (record.odometerKm - previous) / liters;
      const consumptionKmpl = sanitizeConsumptionKmpl(rawKmpl);
      const historicalAverageKmpl =
        history.totalLiters > 0
          ? Math.round((history.totalDistance / history.totalLiters) * 100) / 100
          : null;
      previousOdometer.set(record.vehicleId, record.odometerKm);
      if (consumptionKmpl !== null && previous !== undefined) {
        history.totalDistance += record.odometerKm - previous;
        history.totalLiters += liters;
        historicalAverages.set(record.vehicleId, history);
      }
      return { ...record, consumptionKmpl, historicalAverageKmpl };
    });

    return enriched.sort((a, b) =>
      b.occurredAt.localeCompare(a.occurredAt) || b.id - a.id,
    );
  });
}

export async function createCompanyFuelRecord(
  companyId: number,
  input: FuelRecordInput,
  responsibleUser = "sistema",
) {
  return withTenantTransaction(companyId, async (transaction) => {
    const [vehicle] = await transaction
      .select({
        id: vehicles.id,
        currentOdometerKm: vehicles.currentOdometerKm,
        fuelBalanceMl: vehicles.fuelBalanceMl,
      })
      .from(vehicles)
      .where(and(eq(vehicles.companyId, companyId), eq(vehicles.id, input.vehicleId)))
      .for("update")
      .limit(1);
    const [driver] = await transaction
      .select({ id: drivers.id })
      .from(drivers)
      .where(and(
        eq(drivers.companyId, companyId),
        eq(drivers.id, input.driverId),
        eq(drivers.status, "active"),
      ))
      .limit(1);
    if (!vehicle || !driver) return { kind: "reference-not-found" as const };

    if (input.odometerKm < vehicle.currentOdometerKm) {
      return { kind: "odometer-below-current" as const, currentOdometerKm: vehicle.currentOdometerKm };
    }

    const [latest] = await transaction
      .select({ odometerKm: fuelRecords.odometerKm, occurredAt: fuelRecords.occurredAt })
      .from(fuelRecords)
      .where(and(eq(fuelRecords.companyId, companyId), eq(fuelRecords.vehicleId, input.vehicleId)))
      .orderBy(desc(fuelRecords.odometerKm), desc(fuelRecords.id))
      .limit(1);
    if (latest && input.odometerKm <= latest.odometerKm) {
      return { kind: "odometer-not-increasing" as const };
    }
    if (latest && input.occurredAt < latest.occurredAt) {
      return { kind: "date-out-of-order" as const };
    }

    const [record] = await transaction
      .insert(fuelRecords)
      .values({ ...input, companyId })
      .returning({ id: fuelRecords.id });
    if (!record) throw new Error("Fuel record insert returned no row");

    // Atualiza o saldo de combustível disponível (+ litros abastecidos)
    await transaction
      .update(vehicles)
      .set({
        fuelBalanceMl: sql`${vehicles.fuelBalanceMl} + ${input.litersMilliliters}`,
      })
      .where(and(eq(vehicles.companyId, companyId), eq(vehicles.id, input.vehicleId)));

    // Atualiza o hodômetro central e grava no histórico permanente
    await syncVehicleOdometerInTx(transaction, {
      companyId,
      vehicleId: input.vehicleId,
      newOdometerKm: input.odometerKm,
      operationType: "fuel",
      sourceRecordId: record.id,
      responsibleUser,
    });

    return { kind: "created" as const, id: record.id };
  });
}

export async function getCompanyFuelSummary(companyId: number): Promise<FleetFuelSummary> {
  return withTenantTransaction(companyId, async (transaction) => {
    const [companyVehicles, allFuel, completedTrips] = await Promise.all([
      transaction
        .select({
          id: vehicles.id,
          plate: vehicles.plate,
          make: vehicles.make,
          model: vehicles.model,
          currentOdometerKm: vehicles.currentOdometerKm,
          fuelBalanceMl: vehicles.fuelBalanceMl,
          averageConsumptionKmpl: vehicles.averageConsumptionKmpl,
        })
        .from(vehicles)
        .where(eq(vehicles.companyId, companyId))
        .orderBy(asc(vehicles.plate)),
      transaction
        .select({
          id: fuelRecords.id,
          vehicleId: fuelRecords.vehicleId,
          litersMilliliters: fuelRecords.litersMilliliters,
          amountCents: fuelRecords.amountCents,
          odometerKm: fuelRecords.odometerKm,
        })
        .from(fuelRecords)
        .where(eq(fuelRecords.companyId, companyId))
        .orderBy(asc(fuelRecords.vehicleId), asc(fuelRecords.odometerKm), asc(fuelRecords.id)),
      transaction
        .select({
          vehicleId: trips.vehicleId,
          distanceKm: trips.distanceKm,
          returnKm: trips.returnKm,
          fuelConsumedMl: trips.fuelConsumedMl,
        })
        .from(trips)
        .where(and(eq(trips.companyId, companyId), eq(trips.status, "completed"))),
    ]);

    const fuelByVehicle = new Map<number, typeof allFuel>();
    for (const r of allFuel) {
      const list = fuelByVehicle.get(r.vehicleId) ?? [];
      list.push(r);
      fuelByVehicle.set(r.vehicleId, list);
    }

    const tripsByVehicle = new Map<number, typeof completedTrips>();
    for (const t of completedTrips) {
      const list = tripsByVehicle.get(t.vehicleId) ?? [];
      list.push(t);
      tripsByVehicle.set(t.vehicleId, list);
    }

    let fleetMeasuredDistanceKm = 0;
    let fleetMeasuredLiters = 0;
    let totalFueledMl = 0;
    let totalConsumedMl = 0;
    let totalFuelBalanceMl = 0;
    let totalSpentCents = 0;

    const vehicleSummaries: VehicleFuelBalanceSummary[] = companyVehicles.map((v) => {
      const vFuel = fuelByVehicle.get(v.id) ?? [];
      const vTrips = tripsByVehicle.get(v.id) ?? [];

      const vFueledMl = vFuel.reduce((sum, r) => sum + r.litersMilliliters, 0);
      const vSpentCents = vFuel.reduce((sum, r) => sum + r.amountCents, 0);
      const maxFuelKm = vFuel.reduce((maxKm, r) => Math.max(maxKm, r.odometerKm), 0);

      let vTripDistanceKm = 0;
      let vTripConsumedMl = 0;
      let maxTripKm = 0;
      for (const t of vTrips) {
        const dist = t.distanceKm ?? 0;
        if (dist > 0) vTripDistanceKm += dist;
        if ((t.returnKm ?? 0) > maxTripKm) maxTripKm = t.returnKm ?? 0;
        if (t.fuelConsumedMl !== null && t.fuelConsumedMl > 0) {
          vTripConsumedMl += t.fuelConsumedMl;
        } else if (dist > 0 && v.averageConsumptionKmpl > 0) {
          vTripConsumedMl += Math.round((dist / v.averageConsumptionKmpl) * 1000);
        }
      }

      // Eficiência real a partir de abastecimentos válidos (sem outliers)
      let validFuelDistanceKm = 0;
      let validFuelLiters = 0;
      for (let i = 1; i < vFuel.length; i++) {
        const prev = vFuel[i - 1]!;
        const curr = vFuel[i]!;
        const deltaKm = curr.odometerKm - prev.odometerKm;
        const liters = curr.litersMilliliters / 1000;
        if (deltaKm > 0 && liters > 0) {
          const kmpl = sanitizeConsumptionKmpl(deltaKm / liters);
          if (kmpl !== null) {
            validFuelDistanceKm += deltaKm;
            validFuelLiters += liters;
          }
        }
      }

      // Prioriza consumo real das rotas concluídas; se ainda não houver rotas, usa intervalos válidos de abastecimento
      let realEfficiencyKmpl: number | null = null;
      let measuredDistanceForCost = 0;
      if (vTripDistanceKm > 0 && vTripConsumedMl > 0) {
        realEfficiencyKmpl = Math.round((vTripDistanceKm / (vTripConsumedMl / 1000)) * 100) / 100;
        fleetMeasuredDistanceKm += vTripDistanceKm;
        fleetMeasuredLiters += vTripConsumedMl / 1000;
        measuredDistanceForCost = vTripDistanceKm;
      } else if (validFuelDistanceKm > 0 && validFuelLiters > 0) {
        realEfficiencyKmpl = Math.round((validFuelDistanceKm / validFuelLiters) * 100) / 100;
        fleetMeasuredDistanceKm += validFuelDistanceKm;
        fleetMeasuredLiters += validFuelLiters;
        measuredDistanceForCost = validFuelDistanceKm;
      }

      const currentOdometerKm = Math.max(v.currentOdometerKm, maxFuelKm, maxTripKm);
      const costPerKmCents =
        measuredDistanceForCost > 0 && vSpentCents > 0
          ? Math.round(vSpentCents / measuredDistanceForCost)
          : null;

      totalFueledMl += vFueledMl;
      totalConsumedMl += vTripConsumedMl;
      totalFuelBalanceMl += v.fuelBalanceMl;
      totalSpentCents += vSpentCents;

      return {
        vehicleId: v.id,
        vehiclePlate: v.plate,
        vehicleModel: `${v.make} ${v.model}`,
        currentOdometerKm,
        fuelBalanceMl: v.fuelBalanceMl,
        fuelBalanceLiters: Math.round((v.fuelBalanceMl / 1000) * 100) / 100,
        averageConsumptionKmpl: v.averageConsumptionKmpl,
        totalFueledLiters: Math.round((vFueledMl / 1000) * 100) / 100,
        totalConsumedLiters: Math.round((vTripConsumedMl / 1000) * 100) / 100,
        totalTripDistanceKm: vTripDistanceKm,
        totalSpentCents: vSpentCents,
        realEfficiencyKmpl,
        costPerKmCents,
        completedTripsCount: vTrips.length,
        fuelRecordsCount: vFuel.length,
      };
    });

    const totalFueledLiters = Math.round((totalFueledMl / 1000) * 100) / 100;
    const totalConsumedLiters = Math.round((totalConsumedMl / 1000) * 100) / 100;
    const totalFuelBalanceLiters = Math.round((totalFuelBalanceMl / 1000) * 100) / 100;
    const fleetAverageKmpl =
      fleetMeasuredLiters > 0
        ? Math.round((fleetMeasuredDistanceKm / fleetMeasuredLiters) * 100) / 100
        : null;
    const averagePricePerLiterCents =
      totalFueledLiters > 0 ? Math.round(totalSpentCents / totalFueledLiters) : null;

    return {
      fleetAverageKmpl,
      totalFueledLiters,
      totalConsumedLiters,
      totalFuelBalanceLiters,
      totalSpentCents,
      averagePricePerLiterCents,
      vehicles: vehicleSummaries,
    };
  });
}
