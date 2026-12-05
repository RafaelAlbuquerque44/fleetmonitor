export type TripDepartureInput = {
  vehicleId: number;
  driverId: number;
  departureAt: string;
  departureKm: number;
  destination: string;
  reason: string;
  checklistStatus: "ok" | "with_issues";
  departureNotes?: string;
};

export type TripReturnInput = {
  returnAt: string;
  returnKm: number;
  returnNotes?: string;
  issuesIdentified?: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseTripDepartureInput(
  value: unknown,
): { value: TripDepartureInput } | { error: string } {
  if (!isRecord(value)) {
    return { error: "O corpo da requisição deve ser um objeto JSON." };
  }

  const vehicleId = Number(value.vehicleId);
  if (!Number.isSafeInteger(vehicleId) || vehicleId <= 0) {
    return { error: "Selecione um veículo válido." };
  }

  const driverId = Number(value.driverId);
  if (!Number.isSafeInteger(driverId) || driverId <= 0) {
    return { error: "Selecione um motorista válido." };
  }

  const departureKm = Number(value.departureKm);
  if (!Number.isSafeInteger(departureKm) || departureKm < 0) {
    return { error: "A quilometragem de saída deve ser um número maior ou igual a zero." };
  }

  const destination = typeof value.destination === "string" ? value.destination.trim() : "";
  if (!destination || destination.length > 200) {
    return { error: "O destino é obrigatório e deve ter até 200 caracteres." };
  }

  const reason = typeof value.reason === "string" ? value.reason.trim() : "";
  if (!reason || reason.length > 200) {
    return { error: "O motivo/justificativa é obrigatório e deve ter até 200 caracteres." };
  }

  if (value.checklistStatus !== "ok" && value.checklistStatus !== "with_issues") {
    return { error: "O status do checklist deve ser 'ok' ou 'with_issues'." };
  }
  const checklistStatus = value.checklistStatus;

  if (typeof value.departureAt !== "string" || isNaN(new Date(value.departureAt).getTime())) {
    return { error: "A data/hora de saída informada é inválida." };
  }
  const departureAt = value.departureAt.trim();

  const departureNotes =
    typeof value.departureNotes === "string" && value.departureNotes.trim().length > 0
      ? value.departureNotes.trim().slice(0, 1000)
      : undefined;

  return {
    value: {
      vehicleId,
      driverId,
      departureAt,
      departureKm,
      destination,
      reason,
      checklistStatus,
      departureNotes,
    },
  };
}

export function parseTripReturnInput(
  value: unknown,
  departureKm?: number,
  departureAt?: string,
): { value: TripReturnInput } | { error: string } {
  if (!isRecord(value)) {
    return { error: "O corpo da requisição deve ser um objeto JSON." };
  }

  const returnKm = Number(value.returnKm);
  if (!Number.isSafeInteger(returnKm) || returnKm < 0) {
    return { error: "A quilometragem de retorno deve ser um número válido." };
  }

  if (departureKm !== undefined && returnKm < departureKm) {
    return {
      error: `A quilometragem de retorno (${returnKm} km) não pode ser inferior à saída (${departureKm} km).`,
    };
  }

  const returnAt =
    typeof value.returnAt === "string" && value.returnAt.trim().length > 0
      ? value.returnAt.trim()
      : new Date().toISOString();

  if (isNaN(new Date(returnAt).getTime())) {
    return { error: "A data/hora de retorno informada é inválida." };
  }

  if (departureAt !== undefined) {
    const depTime = new Date(departureAt).getTime();
    const retTime = new Date(returnAt).getTime();
    if (!isNaN(depTime) && !isNaN(retTime) && retTime < depTime) {
      return {
        error: "A data/hora de retorno não pode ser anterior à data/hora de saída.",
      };
    }
  }

  const returnNotes =
    typeof value.returnNotes === "string" && value.returnNotes.trim().length > 0
      ? value.returnNotes.trim().slice(0, 1000)
      : undefined;

  const issuesIdentified =
    typeof value.issuesIdentified === "string" && value.issuesIdentified.trim().length > 0
      ? value.issuesIdentified.trim().slice(0, 1000)
      : undefined;

  return {
    value: {
      returnAt,
      returnKm,
      returnNotes,
      issuesIdentified,
    },
  };
}

export type TripListQuery = {
  page: number;
  pageSize: number;
  offset: number;
  status?: "in_progress" | "completed";
  vehicleId?: number;
  driverId?: number;
};

export function parseTripListQuery(
  params: URLSearchParams,
): { value: TripListQuery } | { error: string } {
  const page = Math.max(1, Number(params.get("page")) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(params.get("pageSize")) || 25));
  const offset = (page - 1) * pageSize;

  const rawStatus = params.get("status");
  const status =
    rawStatus === "in_progress" || rawStatus === "completed" ? rawStatus : undefined;

  const rawVehicleId = Number(params.get("vehicleId"));
  const vehicleId = Number.isSafeInteger(rawVehicleId) && rawVehicleId > 0 ? rawVehicleId : undefined;

  const rawDriverId = Number(params.get("driverId"));
  const driverId = Number.isSafeInteger(rawDriverId) && rawDriverId > 0 ? rawDriverId : undefined;

  return {
    value: {
      page,
      pageSize,
      offset,
      status,
      vehicleId,
      driverId,
    },
  };
}
