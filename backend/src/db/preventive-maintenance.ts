import { and, desc, eq, max } from "drizzle-orm";
import {
  drivers,
  fuelRecords,
  maintenanceServiceTypeEnum,
  odometerReadings,
  preventiveMaintenancePlans,
  preventiveMaintenanceServiceTypes,
  tireEvents,
  vehicles,
  vehicleServices,
} from "./schema";
import { withTenantTransaction, type TenantTransaction } from "./tenant";
import { syncVehicleOdometerInTx } from "./odometer";
import type {
  OdometerReadingInput,
  PreventiveMaintenancePlanInput,
  VehicleServiceInput,
} from "../routes/fleet-records.validation";

async function getCurrentOdometerKm(
  transaction: TenantTransaction,
  companyId: number,
  vehicleId: number,
) {
  const [reading, fuel, tire, service] = await Promise.all([
    transaction
      .select({ odometerKm: max(odometerReadings.odometerKm) })
      .from(odometerReadings)
      .where(and(
        eq(odometerReadings.companyId, companyId),
        eq(odometerReadings.vehicleId, vehicleId),
      )),
    transaction
      .select({ odometerKm: max(fuelRecords.odometerKm) })
      .from(fuelRecords)
      .where(and(eq(fuelRecords.companyId, companyId), eq(fuelRecords.vehicleId, vehicleId))),
    transaction
      .select({ odometerKm: max(tireEvents.odometerKm) })
      .from(tireEvents)
      .where(and(eq(tireEvents.companyId, companyId), eq(tireEvents.vehicleId, vehicleId))),
    transaction
      .select({ odometerKm: max(vehicleServices.odometerKm) })
      .from(vehicleServices)
      .where(and(
        eq(vehicleServices.companyId, companyId),
        eq(vehicleServices.vehicleId, vehicleId),
      )),
  ]);
  const values = [
    reading[0]?.odometerKm,
    fuel[0]?.odometerKm,
    tire[0]?.odometerKm,
    service[0]?.odometerKm,
  ].filter((value): value is number => value !== null && value !== undefined);
  return values.length === 0 ? null : Math.max(...values);
}

export async function listPreventiveMaintenance(companyId: number) {
  return withTenantTransaction(companyId, async (transaction) => {
    const [companyVehicles, plans, services, readings] = await Promise.all([
      transaction
        .select({
          id: vehicles.id,
          plate: vehicles.plate,
          make: vehicles.make,
          model: vehicles.model,
          currentOdometerKm: vehicles.currentOdometerKm,
        })
        .from(vehicles)
        .where(eq(vehicles.companyId, companyId))
        .orderBy(vehicles.plate),
      transaction
        .select({
          id: preventiveMaintenancePlans.id,
          vehicleId: preventiveMaintenancePlans.vehicleId,
          vehiclePlate: vehicles.plate,
          serviceType: preventiveMaintenancePlans.serviceType,
          nextServiceAt: preventiveMaintenancePlans.nextServiceAt,
          status: preventiveMaintenancePlans.status,
          completedAt: preventiveMaintenancePlans.completedAt,
        })
        .from(preventiveMaintenancePlans)
        .innerJoin(
          vehicles,
          and(
            eq(vehicles.companyId, companyId),
            eq(vehicles.id, preventiveMaintenancePlans.vehicleId),
          ),
        )
        .where(and(
          eq(preventiveMaintenancePlans.companyId, companyId),
          eq(preventiveMaintenancePlans.active, true),
        ))
        .orderBy(vehicles.plate, preventiveMaintenancePlans.serviceType),
      transaction
        .select({
          id: vehicleServices.id,
          vehicleId: vehicleServices.vehicleId,
          vehiclePlate: vehicles.plate,
          driverName: drivers.fullName,
          serviceType: vehicleServices.serviceType,
          description: vehicleServices.description,
          occurredAt: vehicleServices.occurredAt,
          odometerKm: vehicleServices.odometerKm,
        })
        .from(vehicleServices)
        .innerJoin(
          vehicles,
          and(eq(vehicles.companyId, companyId), eq(vehicles.id, vehicleServices.vehicleId)),
        )
        .leftJoin(
          drivers,
          and(eq(drivers.companyId, companyId), eq(drivers.id, vehicleServices.driverId)),
        )
        .where(eq(vehicleServices.companyId, companyId))
        .orderBy(desc(vehicleServices.occurredAt), desc(vehicleServices.id))
        .limit(50),
      transaction
        .select({
          id: odometerReadings.id,
          vehicleId: odometerReadings.vehicleId,
          vehiclePlate: vehicles.plate,
          driverName: drivers.fullName,
          occurredAt: odometerReadings.occurredAt,
          odometerKm: odometerReadings.odometerKm,
          distanceKm: odometerReadings.distanceKm,
        })
        .from(odometerReadings)
        .innerJoin(
          vehicles,
          and(eq(vehicles.companyId, companyId), eq(vehicles.id, odometerReadings.vehicleId)),
        )
        .innerJoin(
          drivers,
          and(eq(drivers.companyId, companyId), eq(drivers.id, odometerReadings.driverId)),
        )
        .where(eq(odometerReadings.companyId, companyId))
        .orderBy(desc(odometerReadings.occurredAt), desc(odometerReadings.id))
        .limit(50),
    ]);
    const odometerGroups = await Promise.all([
      transaction.select({ vehicleId: odometerReadings.vehicleId, odometerKm: max(odometerReadings.odometerKm) })
        .from(odometerReadings).where(eq(odometerReadings.companyId, companyId)).groupBy(odometerReadings.vehicleId),
      transaction.select({ vehicleId: fuelRecords.vehicleId, odometerKm: max(fuelRecords.odometerKm) })
        .from(fuelRecords).where(eq(fuelRecords.companyId, companyId)).groupBy(fuelRecords.vehicleId),
      transaction.select({ vehicleId: tireEvents.vehicleId, odometerKm: max(tireEvents.odometerKm) })
        .from(tireEvents).where(eq(tireEvents.companyId, companyId)).groupBy(tireEvents.vehicleId),
      transaction.select({ vehicleId: vehicleServices.vehicleId, odometerKm: max(vehicleServices.odometerKm) })
        .from(vehicleServices).where(eq(vehicleServices.companyId, companyId)).groupBy(vehicleServices.vehicleId),
    ]);
    const currentOdometers = new Map<number, number>();
    for (const group of odometerGroups) {
      for (const { vehicleId, odometerKm } of group) {
        if (odometerKm !== null) {
          currentOdometers.set(vehicleId, Math.max(currentOdometers.get(vehicleId) ?? odometerKm, odometerKm));
        }
      }
    }
    return {
      vehicles: companyVehicles.map((vehicle) => ({
        id: vehicle.id,
        plate: vehicle.plate,
        make: vehicle.make,
        model: vehicle.model,
        currentOdometerKm: Math.max(vehicle.currentOdometerKm, currentOdometers.get(vehicle.id) ?? 0),
      })),
      plans,
      services,
      readings,
    };
  });
}

export async function savePreventiveMaintenancePlan(
  companyId: number,
  input: PreventiveMaintenancePlanInput,
) {
  return withTenantTransaction(companyId, async (transaction) => {
    const [vehicle] = await transaction
      .select({ id: vehicles.id })
      .from(vehicles)
      .where(and(eq(vehicles.companyId, companyId), eq(vehicles.id, input.vehicleId)))
      .for("update")
      .limit(1);
    if (!vehicle) return { kind: "vehicle-not-found" as const };

    const [plan] = await transaction
      .insert(preventiveMaintenancePlans)
      .values({ ...input, companyId })
      .onConflictDoUpdate({
        target: [
          preventiveMaintenancePlans.companyId,
          preventiveMaintenancePlans.vehicleId,
          preventiveMaintenancePlans.serviceType,
        ],
        set: {
          nextServiceAt: input.nextServiceAt,
          status: "scheduled",
          completedAt: null,
          active: true,
        },
      })
      .returning({ id: preventiveMaintenancePlans.id });
    if (!plan) throw new Error("Preventive maintenance plan upsert returned no row");
    return { kind: "saved" as const, id: plan.id };
  });
}

export async function createOdometerReading(
  companyId: number,
  input: OdometerReadingInput,
  responsibleUser = "sistema",
) {
  return withTenantTransaction(companyId, async (transaction) => {
    const [vehicle] = await transaction
      .select({ id: vehicles.id, currentOdometerKm: vehicles.currentOdometerKm })
      .from(vehicles)
      .where(and(eq(vehicles.companyId, companyId), eq(vehicles.id, input.vehicleId)))
      .for("update")
      .limit(1);
    if (!vehicle) return { kind: "vehicle-not-found" as const };

    const [driver] = await transaction
      .select({ id: drivers.id })
      .from(drivers)
      .where(and(
        eq(drivers.companyId, companyId),
        eq(drivers.id, input.driverId),
        eq(drivers.status, "active"),
      ))
      .limit(1);
    if (!driver) return { kind: "driver-not-found" as const };

    const legacyMax = await getCurrentOdometerKm(transaction, companyId, input.vehicleId);
    const currentOdometerKm = Math.max(vehicle.currentOdometerKm, legacyMax ?? 0);
    if (currentOdometerKm > 0 && input.odometerKm <= currentOdometerKm) {
      return { kind: "odometer-not-increasing" as const, currentOdometerKm };
    }
    const [reading] = await transaction
      .insert(odometerReadings)
      .values({
        ...input,
        companyId,
        distanceKm: currentOdometerKm === 0
          ? null
          : input.odometerKm - currentOdometerKm,
      })
      .returning({
        id: odometerReadings.id,
        distanceKm: odometerReadings.distanceKm,
        odometerKm: odometerReadings.odometerKm,
      });
    if (!reading) throw new Error("Odometer reading insert returned no row");

    await syncVehicleOdometerInTx(transaction, {
      companyId,
      vehicleId: input.vehicleId,
      newOdometerKm: input.odometerKm,
      operationType: "reading",
      sourceRecordId: reading.id,
      responsibleUser,
    });

    return { kind: "saved" as const, ...reading };
  });
}

export async function createVehicleService(
  companyId: number,
  input: VehicleServiceInput,
  responsibleUser = "sistema",
) {
  return withTenantTransaction(companyId, async (transaction) => {
    const [vehicle] = await transaction
      .select({ id: vehicles.id, currentOdometerKm: vehicles.currentOdometerKm })
      .from(vehicles)
      .where(and(eq(vehicles.companyId, companyId), eq(vehicles.id, input.vehicleId)))
      .for("update")
      .limit(1);
    if (!vehicle) return { kind: "vehicle-not-found" as const };

    if (input.driverId !== null) {
      const [driver] = await transaction
        .select({ id: drivers.id })
        .from(drivers)
        .where(and(
          eq(drivers.companyId, companyId),
          eq(drivers.id, input.driverId),
          eq(drivers.status, "active"),
        ))
        .limit(1);
      if (!driver) return { kind: "driver-not-found" as const };
    }

    // Manutenção usa automaticamente o hodômetro central do veículo (sem alterar de forma independente)
    const effectiveOdometerKm =
      input.odometerKm === null
        ? null
        : Math.max(vehicle.currentOdometerKm, input.odometerKm);

    const [service] = await transaction
      .insert(vehicleServices)
      .values({ ...input, odometerKm: effectiveOdometerKm, companyId })
      .returning({ id: vehicleServices.id });
    if (!service) throw new Error("Vehicle service insert returned no row");

    if (effectiveOdometerKm !== null) {
      await syncVehicleOdometerInTx(transaction, {
        companyId,
        vehicleId: input.vehicleId,
        newOdometerKm: effectiveOdometerKm,
        operationType: "maintenance",
        sourceRecordId: service.id,
        responsibleUser,
        allowUpdate: false,
      });
    }

    const isPreventivePlanType = (preventiveMaintenanceServiceTypes as readonly string[]).includes(
      input.serviceType,
    );
    if (isPreventivePlanType) {
      await transaction
        .update(preventiveMaintenancePlans)
        .set({
          status: "completed",
          completedAt: input.occurredAt,
        })
        .where(and(
          eq(preventiveMaintenancePlans.companyId, companyId),
          eq(preventiveMaintenancePlans.vehicleId, input.vehicleId),
          eq(preventiveMaintenancePlans.serviceType, input.serviceType),
          eq(preventiveMaintenancePlans.active, true),
        ));
    }

    return { kind: "saved" as const, id: service.id };
  });
}

export type PreventiveKanbanTargetColumn =
  | "overdue"
  | "soon"
  | "upcoming"
  | "workshop"
  | "completed";

function isoDateWithOffset(daysFromNow: number): string {
  const todaySp = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  const date = new Date(`${todaySp}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + daysFromNow);
  return date.toISOString().slice(0, 10);
}

export async function updatePreventivePlanKanbanStatus(
  companyId: number,
  planId: number,
  targetColumn: PreventiveKanbanTargetColumn,
) {
  return withTenantTransaction(companyId, async (transaction) => {
    const [plan] = await transaction
      .select({
        id: preventiveMaintenancePlans.id,
        vehicleId: preventiveMaintenancePlans.vehicleId,
        serviceType: preventiveMaintenancePlans.serviceType,
        nextServiceAt: preventiveMaintenancePlans.nextServiceAt,
        status: preventiveMaintenancePlans.status,
        completedAt: preventiveMaintenancePlans.completedAt,
      })
      .from(preventiveMaintenancePlans)
      .where(and(
        eq(preventiveMaintenancePlans.companyId, companyId),
        eq(preventiveMaintenancePlans.id, planId),
        eq(preventiveMaintenancePlans.active, true),
      ))
      .for("update")
      .limit(1);

    if (!plan) return { kind: "plan-not-found" as const };

    if (targetColumn === "completed") {
      if (plan.status === "completed") {
        return {
          kind: "updated" as const,
          alreadyCompleted: true,
          id: plan.id,
          status: plan.status,
          nextServiceAt: plan.nextServiceAt,
          completedAt: plan.completedAt,
        };
      }
      const todayIso = isoDateWithOffset(0);
      await transaction
        .update(preventiveMaintenancePlans)
        .set({ status: "completed", completedAt: todayIso })
        .where(and(eq(preventiveMaintenancePlans.companyId, companyId), eq(preventiveMaintenancePlans.id, plan.id)));

      // Se não houver outro plano em oficina para o veículo, libera-o caso esteja em manutenção
      const remainingInWorkshop = await transaction
        .select({ id: preventiveMaintenancePlans.id })
        .from(preventiveMaintenancePlans)
        .where(and(
          eq(preventiveMaintenancePlans.companyId, companyId),
          eq(preventiveMaintenancePlans.vehicleId, plan.vehicleId),
          eq(preventiveMaintenancePlans.status, "in_workshop"),
          eq(preventiveMaintenancePlans.active, true),
        ))
        .limit(1);
      if (remainingInWorkshop.length === 0) {
        await transaction
          .update(vehicles)
          .set({ status: "operational" })
          .where(and(
            eq(vehicles.companyId, companyId),
            eq(vehicles.id, plan.vehicleId),
            eq(vehicles.status, "maintenance"),
          ));
      }

      return {
        kind: "updated" as const,
        alreadyCompleted: false,
        id: plan.id,
        status: "completed" as const,
        nextServiceAt: plan.nextServiceAt,
        completedAt: todayIso,
      };
    }

    if (targetColumn === "workshop") {
      await transaction
        .update(preventiveMaintenancePlans)
        .set({ status: "in_workshop", completedAt: null })
        .where(and(eq(preventiveMaintenancePlans.companyId, companyId), eq(preventiveMaintenancePlans.id, plan.id)));

      await transaction
        .update(vehicles)
        .set({ status: "maintenance" })
        .where(and(
          eq(vehicles.companyId, companyId),
          eq(vehicles.id, plan.vehicleId),
          eq(vehicles.status, "operational"),
        ));

      return {
        kind: "updated" as const,
        alreadyCompleted: false,
        id: plan.id,
        status: "in_workshop" as const,
        nextServiceAt: plan.nextServiceAt,
        completedAt: null,
      };
    }

    const offsetDays = targetColumn === "overdue" ? -1 : targetColumn === "soon" ? 3 : 20;
    const nextServiceAt = isoDateWithOffset(offsetDays);
    await transaction
      .update(preventiveMaintenancePlans)
      .set({ status: "scheduled", nextServiceAt, completedAt: null })
      .where(and(eq(preventiveMaintenancePlans.companyId, companyId), eq(preventiveMaintenancePlans.id, plan.id)));

    return {
      kind: "updated" as const,
      alreadyCompleted: false,
      id: plan.id,
      status: "scheduled" as const,
      nextServiceAt,
      completedAt: null,
    };
  });
}
