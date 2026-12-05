import { and, asc, desc, eq, inArray, isNull, max } from "drizzle-orm";
import { fuelRecords, odometerReadings, tireEvents, tires, vehicles, vehicleServices } from "./schema";
import { withTenantTransaction, type TenantTransaction } from "./tenant";
import { syncVehicleOdometerInTx } from "./odometer";
import type { TireEventInput, TireInput } from "../routes/fleet-records.validation";

async function getVehicleMaxOdometerKm(
  transaction: TenantTransaction,
  companyId: number,
  vehicleId: number,
): Promise<number | null> {
  const [vehicleRow, reading, fuel, tireEv, service, tireInst] = await Promise.all([
    transaction
      .select({ odometerKm: vehicles.currentOdometerKm })
      .from(vehicles)
      .where(and(eq(vehicles.companyId, companyId), eq(vehicles.id, vehicleId)))
      .limit(1),
    transaction
      .select({ odometerKm: max(odometerReadings.odometerKm) })
      .from(odometerReadings)
      .where(and(eq(odometerReadings.companyId, companyId), eq(odometerReadings.vehicleId, vehicleId))),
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
      .where(and(eq(vehicleServices.companyId, companyId), eq(vehicleServices.vehicleId, vehicleId))),
    transaction
      .select({ odometerKm: max(tires.installedOdometerKm) })
      .from(tires)
      .where(and(eq(tires.companyId, companyId), eq(tires.vehicleId, vehicleId))),
  ]);
  const values = [
    vehicleRow[0]?.odometerKm && vehicleRow[0].odometerKm > 0 ? vehicleRow[0].odometerKm : null,
    reading[0]?.odometerKm,
    fuel[0]?.odometerKm,
    tireEv[0]?.odometerKm,
    service[0]?.odometerKm,
    tireInst[0]?.odometerKm,
  ].filter((v): v is number => v !== null && v !== undefined);
  return values.length === 0 ? null : Math.max(...values);
}

export async function listCompanyTires(companyId: number) {
  return withTenantTransaction(companyId, async (transaction) => {
    const tireRows = await transaction
      .select({
        id: tires.id,
        vehicleId: tires.vehicleId,
        vehiclePlate: vehicles.plate,
        vehicleCurrentOdometerKm: vehicles.currentOdometerKm,
        position: tires.position,
        brand: tires.brand,
        model: tires.model,
        size: tires.size,
        serialCode: tires.serialCode,
        expectedLifeKm: tires.expectedLifeKm,
        installedAt: tires.installedAt,
        installedOdometerKm: tires.installedOdometerKm,
        removedAt: tires.removedAt,
        removedOdometerKm: tires.removedOdometerKm,
      })
      .from(tires)
      .innerJoin(
        vehicles,
        and(eq(vehicles.companyId, companyId), eq(vehicles.id, tires.vehicleId)),
      )
      .where(eq(tires.companyId, companyId))
      .orderBy(desc(tires.createdAt), desc(tires.id))
      .limit(200);
    if (tireRows.length === 0) return [];

    const tireIds = tireRows.map((tire) => tire.id);
    const [readingRows, fuelRows, tireEventRows, serviceRows, events] = await Promise.all([
      transaction
        .select({ vehicleId: odometerReadings.vehicleId, odometerKm: max(odometerReadings.odometerKm) })
        .from(odometerReadings)
        .where(eq(odometerReadings.companyId, companyId))
        .groupBy(odometerReadings.vehicleId),
      transaction
        .select({ vehicleId: fuelRecords.vehicleId, odometerKm: max(fuelRecords.odometerKm) })
        .from(fuelRecords)
        .where(eq(fuelRecords.companyId, companyId))
        .groupBy(fuelRecords.vehicleId),
      transaction
        .select({ vehicleId: tireEvents.vehicleId, odometerKm: max(tireEvents.odometerKm) })
        .from(tireEvents)
        .where(eq(tireEvents.companyId, companyId))
        .groupBy(tireEvents.vehicleId),
      transaction
        .select({ vehicleId: vehicleServices.vehicleId, odometerKm: max(vehicleServices.odometerKm) })
        .from(vehicleServices)
        .where(eq(vehicleServices.companyId, companyId))
        .groupBy(vehicleServices.vehicleId),
      transaction
        .select({
          id: tireEvents.id,
          tireId: tireEvents.tireId,
          type: tireEvents.type,
          position: tireEvents.position,
          description: tireEvents.description,
          occurredAt: tireEvents.occurredAt,
          odometerKm: tireEvents.odometerKm,
        })
        .from(tireEvents)
        .where(and(eq(tireEvents.companyId, companyId), inArray(tireEvents.tireId, tireIds)))
        .orderBy(asc(tireEvents.occurredAt), asc(tireEvents.id)),
    ]);

    const latestOdometers = new Map<number, number>();
    for (const row of tireRows) {
      if (row.vehicleCurrentOdometerKm > 0) {
        latestOdometers.set(
          row.vehicleId,
          Math.max(latestOdometers.get(row.vehicleId) ?? 0, row.vehicleCurrentOdometerKm),
        );
      }
    }
    for (const group of [readingRows, fuelRows, tireEventRows, serviceRows]) {
      for (const row of group) {
        if (row.odometerKm !== null) {
          latestOdometers.set(row.vehicleId, Math.max(latestOdometers.get(row.vehicleId) ?? 0, row.odometerKm));
        }
      }
    }

    const eventsByTire = new Map<number, typeof events>();
    for (const event of events) {
      const current = eventsByTire.get(event.tireId) ?? [];
      current.push(event);
      eventsByTire.set(event.tireId, current);
    }

    return tireRows.map(({ vehicleCurrentOdometerKm: _vc, ...tire }) => {
      const endOdometer = tire.removedOdometerKm ?? latestOdometers.get(tire.vehicleId) ?? tire.installedOdometerKm;
      return {
        ...tire,
        usageKm: Math.max(0, endOdometer - tire.installedOdometerKm),
        events: eventsByTire.get(tire.id) ?? [],
      };
    });
  });
}

export async function createCompanyTire(
  companyId: number,
  input: TireInput,
  responsibleUser = "sistema",
) {
  return withTenantTransaction(companyId, async (transaction) => {
    const [vehicle] = await transaction
      .select({ id: vehicles.id, currentOdometerKm: vehicles.currentOdometerKm })
      .from(vehicles)
      .where(and(eq(vehicles.companyId, companyId), eq(vehicles.id, input.vehicleId)))
      .limit(1);
    if (!vehicle) return { kind: "vehicle-not-found" as const };

    if (input.serialCode) {
      const [activeSameSerial] = await transaction
        .select({ id: tires.id })
        .from(tires)
        .where(and(
          eq(tires.companyId, companyId),
          eq(tires.serialCode, input.serialCode),
          isNull(tires.removedAt),
        ))
        .limit(1);
      if (activeSameSerial) {
        return { kind: "serial-in-use" as const };
      }
    }

    const latestVehicleKm = await getVehicleMaxOdometerKm(transaction, companyId, input.vehicleId);
    if (latestVehicleKm !== null && input.installedOdometerKm < latestVehicleKm) {
      return { kind: "odometer-outdated" as const };
    }

    const [existing] = await transaction
      .select({ id: tires.id, installedOdometerKm: tires.installedOdometerKm, position: tires.position })
      .from(tires)
      .where(and(
        eq(tires.companyId, companyId),
        eq(tires.vehicleId, input.vehicleId),
        eq(tires.position, input.position),
        isNull(tires.removedAt),
      ))
      .for("update");
    if (existing && input.installedOdometerKm < existing.installedOdometerKm) {
      return { kind: "odometer-outdated" as const };
    }

    const fullLabel = [input.brand, input.model, input.size].filter(Boolean).join(" ");

    if (existing) {
      await transaction
        .update(tires)
        .set({ removedAt: input.installedAt, removedOdometerKm: input.installedOdometerKm })
        .where(and(eq(tires.companyId, companyId), eq(tires.id, existing.id)));
      await transaction.insert(tireEvents).values({
        companyId,
        vehicleId: input.vehicleId,
        tireId: existing.id,
        type: "replacement",
        position: existing.position,
        description: `Substituído por pneu ${fullLabel}.`,
        occurredAt: input.installedAt,
        odometerKm: input.installedOdometerKm,
      });
    }

    const [tire] = await transaction
      .insert(tires)
      .values({ ...input, companyId })
      .returning({ id: tires.id });
    if (!tire) throw new Error("Tire insert returned no row");

    await syncVehicleOdometerInTx(transaction, {
      companyId,
      vehicleId: input.vehicleId,
      newOdometerKm: input.installedOdometerKm,
      operationType: "tire_installation",
      sourceRecordId: tire.id,
      responsibleUser,
      allowUpdate: false,
    });

    await transaction.insert(tireEvents).values({
      companyId,
      vehicleId: input.vehicleId,
      tireId: tire.id,
      type: "installation",
      position: input.position,
      description: `Instalação do pneu ${fullLabel} na posição ${input.position}${existing ? " (substituição)" : ""}.`,
      occurredAt: input.installedAt,
      odometerKm: input.installedOdometerKm,
    });
    return { kind: "created" as const, id: tire.id };
  });
}

export async function createCompanyTireEvent(
  companyId: number,
  tireId: number,
  input: TireEventInput,
  responsibleUser = "sistema",
) {
  return withTenantTransaction(companyId, async (transaction) => {
    const [tire] = await transaction
      .select({
        id: tires.id,
        vehicleId: tires.vehicleId,
        position: tires.position,
        brand: tires.brand,
        installedAt: tires.installedAt,
        installedOdometerKm: tires.installedOdometerKm,
        removedAt: tires.removedAt,
        removedOdometerKm: tires.removedOdometerKm,
      })
      .from(tires)
      .where(and(eq(tires.companyId, companyId), eq(tires.id, tireId)))
      .limit(1);
    if (!tire) return { kind: "tire-not-found" as const };
    if (tire.removedAt !== null) return { kind: "tire-removed" as const };
    if (input.occurredAt < tire.installedAt || input.odometerKm < tire.installedOdometerKm) {
      return { kind: "event-before-installation" as const };
    }

    // Atualiza o hodômetro do veículo se o evento trouxer uma leitura mais recente
    const [vehicle] = await transaction
      .select({ currentOdometerKm: vehicles.currentOdometerKm })
      .from(vehicles)
      .where(and(eq(vehicles.companyId, companyId), eq(vehicles.id, tire.vehicleId)))
      .limit(1);
    if (vehicle && input.odometerKm > vehicle.currentOdometerKm) {
      await transaction
        .update(vehicles)
        .set({ currentOdometerKm: input.odometerKm })
        .where(and(eq(vehicles.companyId, companyId), eq(vehicles.id, tire.vehicleId)));
    }

    let recordedPosition = tire.position;

    // Rodízio operacional: move pneu para targetPosition (ou troca atomicamente com o pneu lá instalado)
    if (input.type === "rotation" && input.targetPosition && input.targetPosition !== tire.position) {
      const targetPos = input.targetPosition;
      const [otherTire] = await transaction
        .select({ id: tires.id, position: tires.position, brand: tires.brand })
        .from(tires)
        .where(and(
          eq(tires.companyId, companyId),
          eq(tires.vehicleId, tire.vehicleId),
          eq(tires.position, targetPos),
          isNull(tires.removedAt),
        ))
        .for("update");

      if (otherTire) {
        const tempPosition = `__swap_${tire.id}_${otherTire.id}__`;
        await transaction
          .update(tires)
          .set({ position: tempPosition })
          .where(and(eq(tires.companyId, companyId), eq(tires.id, otherTire.id)));
        await transaction
          .update(tires)
          .set({ position: targetPos })
          .where(and(eq(tires.companyId, companyId), eq(tires.id, tire.id)));
        await transaction
          .update(tires)
          .set({ position: tire.position })
          .where(and(eq(tires.companyId, companyId), eq(tires.id, otherTire.id)));

        await transaction.insert(tireEvents).values({
          companyId,
          vehicleId: tire.vehicleId,
          tireId: otherTire.id,
          type: "rotation",
          position: tire.position,
          description: `Rodízio: movido de ${targetPos} para ${tire.position} (${input.description}).`,
          occurredAt: input.occurredAt,
          odometerKm: input.odometerKm,
        });
      } else {
        await transaction
          .update(tires)
          .set({ position: targetPos })
          .where(and(eq(tires.companyId, companyId), eq(tires.id, tire.id)));
      }
      recordedPosition = `${tire.position} → ${targetPos}`;
    }

    // Remoção ou descarte: retira do eixo e preserva permanentemente no histórico
    if (input.type === "removal" || input.type === "discard") {
      await transaction
        .update(tires)
        .set({
          removedAt: input.occurredAt,
          removedOdometerKm: input.odometerKm,
        })
        .where(and(eq(tires.companyId, companyId), eq(tires.id, tire.id)));
    }

    const [event] = await transaction
      .insert(tireEvents)
      .values({
        companyId,
        vehicleId: tire.vehicleId,
        tireId,
        type: input.type,
        position: recordedPosition,
        description: input.description,
        occurredAt: input.occurredAt,
        odometerKm: input.odometerKm,
      })
      .returning({ id: tireEvents.id });
    if (!event) throw new Error("Tire event insert returned no row");

    await syncVehicleOdometerInTx(transaction, {
      companyId,
      vehicleId: tire.vehicleId,
      newOdometerKm: input.odometerKm,
      operationType: "tire_event",
      sourceRecordId: event.id,
      responsibleUser,
      allowUpdate: false,
    });

    return { kind: "created" as const, id: event.id };
  });
}
