import { and, desc, eq } from "drizzle-orm";
import { odometerHistory, odometerOperationTypeEnum, vehicles } from "./schema";
import { withTenantTransaction, type TenantTransaction } from "./tenant";

export type OdometerOperationType = (typeof odometerOperationTypeEnum.enumValues)[number];

export type OdometerHistoryEntry = {
  id: number;
  vehicleId: number;
  vehiclePlate: string;
  previousOdometerKm: number;
  newOdometerKm: number;
  operationType: OdometerOperationType;
  sourceRecordId: number | null;
  responsibleUser: string;
  justification: string | null;
  recordedAt: string;
};

/**
 * Sincroniza a quilometragem central do veículo dentro de uma transação já aberta.
 * - Usa `FOR UPDATE` para evitar condições de concorrência.
 * - Impede regressão de hodômetro (exceto no procedimento auditado de correção).
 * - Evita duplicidade para o mesmo par (operationType, sourceRecordId).
 */
export async function syncVehicleOdometerInTx(
  tx: TenantTransaction,
  params: {
    companyId: number;
    vehicleId: number;
    newOdometerKm: number;
    operationType: Exclude<OdometerOperationType, "correction">;
    sourceRecordId: number | null;
    responsibleUser: string;
    strictlyIncreasing?: boolean;
    allowUpdate?: boolean;
  },
): Promise<
  | { kind: "ok"; previousOdometerKm: number; newOdometerKm: number }
  | { kind: "vehicle-not-found" }
  | { kind: "odometer-below-current"; currentOdometerKm: number }
> {
  const [vehicle] = await tx
    .select({ id: vehicles.id, currentOdometerKm: vehicles.currentOdometerKm })
    .from(vehicles)
    .where(and(eq(vehicles.companyId, params.companyId), eq(vehicles.id, params.vehicleId)))
    .for("update")
    .limit(1);

  if (!vehicle) return { kind: "vehicle-not-found" };

  const currentKm = vehicle.currentOdometerKm;

  if (params.strictlyIncreasing && currentKm > 0 && params.newOdometerKm <= currentKm) {
    return { kind: "odometer-below-current", currentOdometerKm: currentKm };
  }
  if (!params.strictlyIncreasing && params.newOdometerKm < currentKm) {
    return { kind: "odometer-below-current", currentOdometerKm: currentKm };
  }

  // Impede registro duplicado da mesma operação
  if (params.sourceRecordId !== null) {
    const [existing] = await tx
      .select({ id: odometerHistory.id })
      .from(odometerHistory)
      .where(and(
        eq(odometerHistory.companyId, params.companyId),
        eq(odometerHistory.vehicleId, params.vehicleId),
        eq(odometerHistory.operationType, params.operationType),
        eq(odometerHistory.sourceRecordId, params.sourceRecordId),
      ))
      .limit(1);
    if (existing) {
      return { kind: "ok", previousOdometerKm: currentKm, newOdometerKm: currentKm };
    }
  }

  const effectiveNextKm = params.allowUpdate === false
    ? currentKm
    : Math.max(currentKm, params.newOdometerKm);

  if (params.allowUpdate !== false && effectiveNextKm > currentKm) {
    await tx
      .update(vehicles)
      .set({ currentOdometerKm: effectiveNextKm })
      .where(and(eq(vehicles.companyId, params.companyId), eq(vehicles.id, params.vehicleId)));
  }

  await tx.insert(odometerHistory).values({
    companyId: params.companyId,
    vehicleId: params.vehicleId,
    previousOdometerKm: currentKm,
    newOdometerKm: effectiveNextKm,
    operationType: params.operationType,
    sourceRecordId: params.sourceRecordId,
    responsibleUser: params.responsibleUser,
    justification: null,
  });

  return { kind: "ok", previousOdometerKm: currentKm, newOdometerKm: effectiveNextKm };
}

/**
 * Procedimento específico e auditado de correção de hodômetro.
 * Exige justificativa, preserva o valor anterior e registra usuário + data/hora.
 */
export async function correctCompanyVehicleOdometer(
  companyId: number,
  vehicleId: number,
  input: { newOdometerKm: number; justification: string },
  responsibleUser: string,
): Promise<
  | { kind: "ok"; previousOdometerKm: number; newOdometerKm: number }
  | { kind: "vehicle-not-found" }
> {
  return withTenantTransaction(companyId, async (tx) => {
    const [vehicle] = await tx
      .select({ id: vehicles.id, currentOdometerKm: vehicles.currentOdometerKm })
      .from(vehicles)
      .where(and(eq(vehicles.companyId, companyId), eq(vehicles.id, vehicleId)))
      .for("update")
      .limit(1);

    if (!vehicle) return { kind: "vehicle-not-found" };

    const previousOdometerKm = vehicle.currentOdometerKm;

    await tx
      .update(vehicles)
      .set({ currentOdometerKm: input.newOdometerKm })
      .where(and(eq(vehicles.companyId, companyId), eq(vehicles.id, vehicleId)));

    await tx.insert(odometerHistory).values({
      companyId,
      vehicleId,
      previousOdometerKm,
      newOdometerKm: input.newOdometerKm,
      operationType: "correction",
      sourceRecordId: null,
      responsibleUser,
      justification: input.justification,
    });

    return { kind: "ok", previousOdometerKm, newOdometerKm: input.newOdometerKm };
  });
}

export async function listCompanyVehicleOdometerHistory(
  companyId: number,
  vehicleId: number,
): Promise<OdometerHistoryEntry[] | null> {
  return withTenantTransaction(companyId, async (tx) => {
    const [vehicle] = await tx
      .select({ id: vehicles.id, plate: vehicles.plate })
      .from(vehicles)
      .where(and(eq(vehicles.companyId, companyId), eq(vehicles.id, vehicleId)))
      .limit(1);
    if (!vehicle) return null;

    const rows = await tx
      .select({
        id: odometerHistory.id,
        vehicleId: odometerHistory.vehicleId,
        previousOdometerKm: odometerHistory.previousOdometerKm,
        newOdometerKm: odometerHistory.newOdometerKm,
        operationType: odometerHistory.operationType,
        sourceRecordId: odometerHistory.sourceRecordId,
        responsibleUser: odometerHistory.responsibleUser,
        justification: odometerHistory.justification,
        recordedAt: odometerHistory.recordedAt,
      })
      .from(odometerHistory)
      .where(and(
        eq(odometerHistory.companyId, companyId),
        eq(odometerHistory.vehicleId, vehicleId),
      ))
      .orderBy(desc(odometerHistory.recordedAt), desc(odometerHistory.id))
      .limit(200);

    return rows.map((row) => ({
      ...row,
      vehiclePlate: vehicle.plate,
      recordedAt: row.recordedAt.toISOString(),
    }));
  });
}
