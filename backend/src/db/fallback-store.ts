import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { AuthenticatedUser } from "../middleware/auth";
import type { DriverInput } from "../routes/drivers.validation";
import type { VehicleInput } from "../routes/vehicles.validation";
import type { vehicleStatusEnum } from "./schema";

export const fallbackAdminUser: AuthenticatedUser = {
  id: 1,
  email: "admin",
  companyId: 1,
  companyName: "FleetMonitor Admin",
  readOnly: false,
};

const FALLBACK_SECRET = process.env.FALLBACK_SECRET || "fleetmonitor-fallback-secret-2026";

type FallbackSession = {
  user: AuthenticatedUser;
  expiresAt: Date;
};

const fallbackSessions = new Map<string, FallbackSession>();

function createSignedFallbackToken(user: AuthenticatedUser): { token: string; expiresAt: Date } {
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const payload = JSON.stringify({
    id: user.id,
    email: user.email,
    companyId: user.companyId,
    companyName: user.companyName,
    readOnly: user.readOnly,
    exp: expiresAt.getTime(),
  });
  const data = Buffer.from(payload).toString("base64url");
  const signature = createHmac("sha256", FALLBACK_SECRET).update(data).digest("base64url");
  const token = `fb_${data}.${signature}`;

  const tokenHash = createHash("sha256").update(token).digest("hex");
  fallbackSessions.set(tokenHash, { user, expiresAt });

  return { token, expiresAt };
}

export function fallbackAuthenticate(
  email: string,
  password: string,
): { user: AuthenticatedUser; token: string; expiresAt: Date } | null {
  if (process.env.NODE_ENV === "production") {
    return null;
  }

  const normalizedEmail = email.trim().toLowerCase();
  const allowedUser = (process.env.FALLBACK_ADMIN_USER || "admin").toLowerCase();
  const allowedEmail = "admin@admin.com";

  if (normalizedEmail !== allowedUser && normalizedEmail !== allowedEmail) {
    return null;
  }

  const expectedPassword = process.env.FALLBACK_ADMIN_PASSWORD || "admin";
  const providedHash = createHash("sha256").update(password).digest();
  const expectedHash = createHash("sha256").update(expectedPassword).digest();

  if (!timingSafeEqual(providedHash, expectedHash)) {
    return null;
  }

  const { token, expiresAt } = createSignedFallbackToken(fallbackAdminUser);

  return {
    user: fallbackAdminUser,
    token,
    expiresAt,
  };
}

const revokedFallbackTokens = new Set<string>();

export function fallbackFindSessionUser(token: string | undefined): AuthenticatedUser | null {
  if (!token) return null;

  // 1. Tenta buscar no cache em memória
  const tokenHash = createHash("sha256").update(token).digest("hex");
  if (revokedFallbackTokens.has(tokenHash)) {
    return null;
  }
  const session = fallbackSessions.get(tokenHash);
  if (session) {
    if (session.expiresAt.getTime() <= Date.now()) {
      fallbackSessions.delete(tokenHash);
      return null;
    }
    return session.user;
  }

  // 2. Se for um token assinado (fb_...), valida a assinatura criptográfica (persistente entre reloads)
  if (token.startsWith("fb_")) {
    const parts = token.slice(3).split(".");
    if (parts.length !== 2) return null;
    const [data, signature] = parts;
    if (!data || !signature) return null;

    const expectedSignature = createHmac("sha256", FALLBACK_SECRET).update(data).digest("base64url");
    const sigBuffer = Buffer.from(signature);
    const expectedBuffer = Buffer.from(expectedSignature);

    if (sigBuffer.length !== expectedBuffer.length || !timingSafeEqual(sigBuffer, expectedBuffer)) {
      return null;
    }

    try {
      const payload = JSON.parse(Buffer.from(data, "base64url").toString("utf-8"));
      if (typeof payload.exp !== "number" || payload.exp <= Date.now()) {
        return null;
      }
      const user: AuthenticatedUser = {
        id: payload.id,
        email: payload.email,
        companyId: payload.companyId,
        companyName: payload.companyName,
        readOnly: payload.readOnly,
      };
      // Reinsere no cache para lookups subsequentes em 0ms
      fallbackSessions.set(tokenHash, { user, expiresAt: new Date(payload.exp) });
      return user;
    } catch {
      return null;
    }
  }

  return null;
}

export function fallbackLogout(token: string | undefined): void {
  if (!token) return;
  const tokenHash = createHash("sha256").update(token).digest("hex");
  fallbackSessions.delete(tokenHash);
  revokedFallbackTokens.add(tokenHash);
}

import { sanitizeConsumptionKmpl, type FleetFuelSummary, type VehicleFuelBalanceSummary } from "./fuel";
import type { OdometerHistoryEntry, OdometerOperationType } from "./odometer";

// -------------------------------------------------------------
// Histórico Centralizado de Hodômetro (Fallback)
// -------------------------------------------------------------
type StoredFallbackOdometerHistory = OdometerHistoryEntry & { companyId: number };
let nextOdometerHistoryId = 1;
const fallbackOdometerHistory: StoredFallbackOdometerHistory[] = [];

function recordFallbackOdometer(params: {
  companyId: number;
  vehicle: FallbackVehicle;
  newOdometerKm: number;
  operationType: OdometerOperationType;
  sourceRecordId: number | null;
  responsibleUser: string;
  justification?: string | null;
  allowUpdate?: boolean;
}) {
  if (params.sourceRecordId !== null && params.operationType !== "correction") {
    const duplicate = fallbackOdometerHistory.some(
      (h) =>
        h.companyId === params.companyId &&
        h.vehicleId === params.vehicle.id &&
        h.operationType === params.operationType &&
        h.sourceRecordId === params.sourceRecordId,
    );
    if (duplicate) return;
  }

  const previousOdometerKm = params.vehicle.currentOdometerKm;
  const effectiveNextKm =
    params.operationType === "correction"
      ? params.newOdometerKm
      : params.allowUpdate === false
        ? previousOdometerKm
        : Math.max(previousOdometerKm, params.newOdometerKm);

  if (params.operationType === "correction" || params.allowUpdate !== false) {
    params.vehicle.currentOdometerKm = effectiveNextKm;
    fallbackVehicleOdometers.set(params.vehicle.id, effectiveNextKm);
  }

  fallbackOdometerHistory.unshift({
    id: nextOdometerHistoryId++,
    companyId: params.companyId,
    vehicleId: params.vehicle.id,
    vehiclePlate: params.vehicle.plate,
    previousOdometerKm,
    newOdometerKm: effectiveNextKm,
    operationType: params.operationType,
    sourceRecordId: params.sourceRecordId,
    responsibleUser: params.responsibleUser,
    justification: params.justification ?? null,
    recordedAt: new Date().toISOString(),
  });
}

export function fallbackListVehicleOdometerHistory(
  companyId: number,
  vehicleId: number,
): OdometerHistoryEntry[] | null {
  const vehicle = fallbackVehicles.find((v) => v.companyId === companyId && v.id === vehicleId);
  if (!vehicle) return null;
  return fallbackOdometerHistory
    .filter((h) => h.companyId === companyId && h.vehicleId === vehicleId)
    .map(({ companyId: _cid, ...entry }) => entry);
}

export function fallbackCorrectVehicleOdometer(
  companyId: number,
  vehicleId: number,
  input: { newOdometerKm: number; justification: string },
  responsibleUser = "sistema",
) {
  const vehicle = fallbackVehicles.find((v) => v.companyId === companyId && v.id === vehicleId);
  if (!vehicle) return { kind: "vehicle-not-found" as const };
  const previousOdometerKm = vehicle.currentOdometerKm;
  recordFallbackOdometer({
    companyId,
    vehicle,
    newOdometerKm: input.newOdometerKm,
    operationType: "correction",
    sourceRecordId: null,
    responsibleUser,
    justification: input.justification,
  });
  return { kind: "ok" as const, previousOdometerKm, newOdometerKm: input.newOdometerKm };
}

// -------------------------------------------------------------
// Veículos em Memória (Fallback para quando o PostgreSQL estiver offline)
// -------------------------------------------------------------
export type FallbackVehicle = {
  id: number;
  companyId: number;
  plate: string;
  chassisNumber: string | null;
  make: string;
  model: string;
  year: number;
  status: (typeof vehicleStatusEnum.enumValues)[number];
  currentOdometerKm: number;
  fuelBalanceMl: number;
  averageConsumptionKmpl: number;
};

let nextVehicleId = 7;
const fallbackVehicles: FallbackVehicle[] = [
  { id: 1, companyId: 1, plate: "BRA2E19", chassisNumber: "9BWZZZ377VT004251", make: "Volvo", model: "FH 540", year: 2023, status: "operational", currentOdometerKm: 54800, fuelBalanceMl: 32000, averageConsumptionKmpl: 10 },
  { id: 2, companyId: 1, plate: "FLT3M20", chassisNumber: "9BWZZZ377VT004252", make: "Scania", model: "R 450", year: 2022, status: "in_operation", currentOdometerKm: 58200, fuelBalanceMl: 48000, averageConsumptionKmpl: 11.2 },
  { id: 3, companyId: 1, plate: "ADM4K21", chassisNumber: "9BWZZZ377VT004253", make: "Mercedes-Benz", model: "Actros 2651", year: 2021, status: "maintenance", currentOdometerKm: 48690, fuelBalanceMl: 0, averageConsumptionKmpl: 9.5 },
  { id: 4, companyId: 1, plate: "VHC5J22", chassisNumber: "9BWZZZ377VT004254", make: "Volkswagen", model: "Delivery 11.180", year: 2020, status: "inactive", currentOdometerKm: 49920, fuelBalanceMl: 0, averageConsumptionKmpl: 10 },
  { id: 5, companyId: 1, plate: "TRK1A01", chassisNumber: "9BWZZZ377VT004255", make: "Volkswagen", model: "Constellation 24.280", year: 2022, status: "operational", currentOdometerKm: 51150, fuelBalanceMl: 0, averageConsumptionKmpl: 9.8 },
  { id: 6, companyId: 1, plate: "DFM2B34", chassisNumber: "9BWZZZ377VT004256", make: "Mercedes-Benz", model: "Atego 1719", year: 2023, status: "stopped", currentOdometerKm: 52380, fuelBalanceMl: 0, averageConsumptionKmpl: 10.5 },
];

export function fallbackListVehicles(
  companyId: number,
  params: {
    page: number;
    pageSize: number;
    offset: number;
    query: string;
    status?: (typeof vehicleStatusEnum.enumValues)[number];
  },
) {
  let filtered = fallbackVehicles.filter((v) => v.companyId === companyId);

  if (params.status) {
    filtered = filtered.filter((v) => v.status === params.status);
  }

  if (params.query.length > 0) {
    const q = params.query.toLowerCase();
    filtered = filtered.filter(
      (v) =>
        v.plate.toLowerCase().includes(q) ||
        v.make.toLowerCase().includes(q) ||
        v.model.toLowerCase().includes(q) ||
        v.year.toString().includes(q),
    );
  }

  const allCompanyVehicles = fallbackVehicles.filter((v) => v.companyId === companyId);
  const statusCounts = {
    operational: allCompanyVehicles.filter((v) => v.status === "operational").length,
    in_operation: allCompanyVehicles.filter((v) => v.status === "in_operation").length,
    stopped: allCompanyVehicles.filter((v) => v.status === "stopped").length,
    maintenance: allCompanyVehicles.filter((v) => v.status === "maintenance").length,
    waiting_part: allCompanyVehicles.filter((v) => v.status === "waiting_part").length,
    waiting_service: allCompanyVehicles.filter((v) => v.status === "waiting_service").length,
    maintenance_completed: allCompanyVehicles.filter((v) => v.status === "maintenance_completed").length,
    inactive: allCompanyVehicles.filter((v) => v.status === "inactive").length,
  };

  const paginated = filtered.slice(params.offset, params.offset + params.pageSize);

  return {
    rows: paginated,
    total: filtered.length,
    statusCounts,
  };
}

export function fallbackGetVehicle(companyId: number, id: number) {
  return fallbackVehicles.find((v) => v.companyId === companyId && v.id === id) ?? null;
}

export function fallbackCreateVehicle(
  companyId: number,
  input: VehicleInput,
  responsibleUser = "sistema",
) {
  const plateExists = fallbackVehicles.some(
    (v) => v.companyId === companyId && v.plate.toUpperCase() === input.plate.toUpperCase(),
  );
  if (plateExists) {
    const err = new Error("Já existe um veículo cadastrado com essa placa.");
    (err as unknown as { code: string }).code = "23505";
    throw err;
  }

  const startingOdometerKm = input.initialOdometerKm ?? 0;

  const newVehicle: FallbackVehicle = {
    id: nextVehicleId++,
    companyId,
    plate: input.plate.toUpperCase(),
    chassisNumber: input.chassisNumber ?? null,
    make: input.make,
    model: input.model,
    year: input.year,
    status: input.status,
    currentOdometerKm: startingOdometerKm,
    fuelBalanceMl: 0,
    averageConsumptionKmpl: input.averageConsumptionKmpl ?? 10,
  };

  fallbackVehicles.push(newVehicle);
  fallbackVehicleOdometers.set(newVehicle.id, startingOdometerKm);
  fallbackOdometerHistory.unshift({
    id: nextOdometerHistoryId++,
    companyId,
    vehicleId: newVehicle.id,
    vehiclePlate: newVehicle.plate,
    previousOdometerKm: 0,
    newOdometerKm: startingOdometerKm,
    operationType: "initial",
    sourceRecordId: newVehicle.id,
    responsibleUser,
    justification: "Quilometragem inicial informada no cadastro do veículo.",
    recordedAt: new Date().toISOString(),
  });
  return newVehicle;
}

export function fallbackUpdateVehicle(companyId: number, id: number, input: VehicleInput) {
  const index = fallbackVehicles.findIndex((v) => v.companyId === companyId && v.id === id);
  if (index === -1) return null;

  const plateConflict = fallbackVehicles.some(
    (v) => v.companyId === companyId && v.id !== id && v.plate.toUpperCase() === input.plate.toUpperCase(),
  );
  if (plateConflict) {
    const err = new Error("Já existe um veículo cadastrado com essa placa.");
    (err as unknown as { code: string }).code = "23505";
    throw err;
  }

  const updated: FallbackVehicle = {
    ...fallbackVehicles[index]!,
    plate: input.plate.toUpperCase(),
    chassisNumber: input.chassisNumber !== undefined ? input.chassisNumber : fallbackVehicles[index]!.chassisNumber,
    make: input.make,
    model: input.model,
    year: input.year,
    status: input.status,
    averageConsumptionKmpl:
      input.averageConsumptionKmpl !== undefined
        ? input.averageConsumptionKmpl
        : fallbackVehicles[index]!.averageConsumptionKmpl,
  };

  fallbackVehicles[index] = updated;
  return updated;
}

export function fallbackDeleteVehicle(companyId: number, id: number) {
  const index = fallbackVehicles.findIndex((v) => v.companyId === companyId && v.id === id);
  if (index === -1) return false;
  fallbackVehicles.splice(index, 1);
  return true;
}

// -------------------------------------------------------------
// Motoristas em Memória (Fallback para quando o PostgreSQL estiver offline)
// -------------------------------------------------------------
export type FallbackDriver = {
  id: number;
  companyId: number;
  fullName: string;
  cpf: string;
  licenseNumber: string;
  licenseCategory: "A" | "B" | "C" | "D" | "E" | "AB" | "AC" | "AD" | "AE";
  licenseExpiresAt: string;
  phone: string | null;
  status: "active" | "inactive";
};

let nextDriverId = 5;
const fallbackDrivers: FallbackDriver[] = [
  {
    id: 1,
    companyId: 1,
    fullName: "Carlos Eduardo Silva",
    cpf: "12345678909",
    licenseNumber: "12345678901",
    licenseCategory: "E",
    licenseExpiresAt: "2028-12-31",
    phone: "(11) 98765-4321",
    status: "active",
  },
  {
    id: 2,
    companyId: 1,
    fullName: "Mariana Souza Santos",
    cpf: "52998224725",
    licenseNumber: "23456789012",
    licenseCategory: "D",
    licenseExpiresAt: "2027-06-15",
    phone: "(11) 97654-3210",
    status: "active",
  },
  {
    id: 3,
    companyId: 1,
    fullName: "Roberto Lima de Oliveira",
    cpf: "39053344705",
    licenseNumber: "34567890123",
    licenseCategory: "C",
    licenseExpiresAt: "2026-09-20",
    phone: "(11) 96543-2109",
    status: "active",
  },
  {
    id: 4,
    companyId: 1,
    fullName: "Fernanda Ribeiro",
    cpf: "71428793860",
    licenseNumber: "45678901234",
    licenseCategory: "B",
    licenseExpiresAt: "2025-11-10",
    phone: "(11) 95432-1098",
    status: "inactive",
  },
];

export function fallbackListDrivers(
  companyId: number,
  params: {
    page: number;
    pageSize: number;
    offset: number;
    query: string;
    status?: "active" | "inactive";
  },
) {
  let filtered = fallbackDrivers.filter((d) => d.companyId === companyId);

  if (params.status) {
    filtered = filtered.filter((d) => d.status === params.status);
  }

  if (params.query.length > 0) {
    const q = params.query.toLowerCase();
    filtered = filtered.filter(
      (d) =>
        d.fullName.toLowerCase().includes(q) ||
        d.cpf.includes(q) ||
        d.licenseNumber.includes(q),
    );
  }

  const allCompanyDrivers = fallbackDrivers.filter((d) => d.companyId === companyId);
  const statusCounts = {
    active: allCompanyDrivers.filter((d) => d.status === "active").length,
    inactive: allCompanyDrivers.filter((d) => d.status === "inactive").length,
  };

  const paginated = filtered.slice(params.offset, params.offset + params.pageSize);

  return {
    rows: paginated,
    total: filtered.length,
    statusCounts,
  };
}

export function fallbackGetDriver(companyId: number, id: number) {
  return fallbackDrivers.find((d) => d.companyId === companyId && d.id === id) ?? null;
}

export function fallbackCreateDriver(companyId: number, input: DriverInput) {
  const cpfExists = fallbackDrivers.some((d) => d.companyId === companyId && d.cpf === input.cpf);
  if (cpfExists) {
    const err = new Error("Já existe um motorista cadastrado com este CPF.");
    (err as unknown as { code: string }).code = "23505";
    throw err;
  }

  const newDriver: FallbackDriver = {
    id: nextDriverId++,
    companyId,
    fullName: input.fullName,
    cpf: input.cpf,
    licenseNumber: input.licenseNumber,
    licenseCategory: input.licenseCategory,
    licenseExpiresAt: input.licenseExpiresAt,
    phone: input.phone,
    status: input.status,
  };

  fallbackDrivers.push(newDriver);
  return newDriver;
}

export function fallbackUpdateDriver(companyId: number, id: number, input: DriverInput) {
  const index = fallbackDrivers.findIndex((d) => d.companyId === companyId && d.id === id);
  if (index === -1) return null;

  const cpfConflict = fallbackDrivers.some(
    (d) => d.companyId === companyId && d.id !== id && d.cpf === input.cpf,
  );
  if (cpfConflict) {
    const err = new Error("Já existe um motorista cadastrado com este CPF.");
    (err as unknown as { code: string }).code = "23505";
    throw err;
  }

  const updated: FallbackDriver = {
    ...fallbackDrivers[index]!,
    fullName: input.fullName,
    cpf: input.cpf,
    licenseNumber: input.licenseNumber,
    licenseCategory: input.licenseCategory,
    licenseExpiresAt: input.licenseExpiresAt,
    phone: input.phone,
    status: input.status,
  };

  fallbackDrivers[index] = updated;
  return updated;
}

export function fallbackDeleteDriver(companyId: number, id: number) {
  const index = fallbackDrivers.findIndex((d) => d.companyId === companyId && d.id === id);
  if (index === -1) return false;
  fallbackDrivers.splice(index, 1);
  return true;
}

export function fallbackSummary(companyId: number) {
  const compVehicles = fallbackVehicles.filter((v) => v.companyId === companyId);
  const totalVehicles = compVehicles.length;
  const statusCounts = {
    operational: compVehicles.filter((v) => v.status === "operational").length,
    in_operation: compVehicles.filter((v) => v.status === "in_operation").length,
    stopped: compVehicles.filter((v) => v.status === "stopped").length,
    maintenance: compVehicles.filter((v) => v.status === "maintenance").length,
    waiting_part: compVehicles.filter((v) => v.status === "waiting_part").length,
    waiting_service: compVehicles.filter((v) => v.status === "waiting_service").length,
    maintenance_completed: compVehicles.filter((v) => v.status === "maintenance_completed").length,
    inactive: compVehicles.filter((v) => v.status === "inactive").length,
  };

  const availableVehicles =
    statusCounts.operational +
    statusCounts.in_operation +
    statusCounts.maintenance_completed;
  const operationalRate = totalVehicles > 0 ? Math.round((availableVehicles / totalVehicles) * 100) : 0;

  const compDrivers = fallbackDrivers.filter((d) => d.companyId === companyId);
  const totalDrivers = compDrivers.length;
  const driverStatusCounts = {
    active: compDrivers.filter((d) => d.status === "active").length,
    inactive: compDrivers.filter((d) => d.status === "inactive").length,
  };

  return {
    totalVehicles,
    statusCounts,
    operationalRate,
    averageDowntimeHours: 0,
    totalDrivers,
    driverStatusCounts,
    refreshedAt: new Date().toISOString(),
  };
}

type FallbackPreventivePlan = {
  id: number;
  companyId: number;
  vehicleId: number;
  vehiclePlate: string;
  serviceType:
    | "oil_change"
    | "brake_pads"
    | "air_filter"
    | "fuel_filter"
    | "cooling_system"
    | "transmission_oil"
    | "general_inspection"
    | "tire_rotation";
  nextServiceAt: string;
  status: "scheduled" | "in_workshop" | "completed";
  completedAt: string | null;
};

type FallbackVehicleService = {
  id: number;
  companyId: number;
  vehicleId: number;
  vehiclePlate: string;
  driverName: string | null;
  serviceType:
    | "oil_change"
    | "brake_pads"
    | "air_filter"
    | "fuel_filter"
    | "cooling_system"
    | "transmission_oil"
    | "general_inspection"
    | "tire_rotation"
    | "washing"
    | "other";
  description: string | null;
  occurredAt: string;
  odometerKm: number | null;
};

type FallbackOdometerReading = {
  id: number;
  companyId: number;
  vehicleId: number;
  vehiclePlate: string;
  driverName: string;
  occurredAt: string;
  odometerKm: number;
  distanceKm: number | null;
};

const fallbackVehicleOdometers = new Map<number, number>([
  [1, 54800],
  [2, 58200],
  [3, 48690],
  [4, 49920],
  [5, 51150],
  [6, 52380],
]);

let nextPreventivePlanId = 4;
const fallbackPreventivePlans: FallbackPreventivePlan[] = [
  {
    id: 1,
    companyId: 1,
    vehicleId: 1,
    vehiclePlate: "BRA2E19",
    serviceType: "oil_change",
    nextServiceAt: "2026-12-15",
    status: "scheduled",
    completedAt: null,
  },
  {
    id: 2,
    companyId: 1,
    vehicleId: 2,
    vehiclePlate: "FLT3M20",
    serviceType: "brake_pads",
    nextServiceAt: "2026-12-05",
    status: "scheduled",
    completedAt: null,
  },
  {
    id: 3,
    companyId: 1,
    vehicleId: 3,
    vehiclePlate: "ADM4K21",
    serviceType: "general_inspection",
    nextServiceAt: "2026-11-20",
    status: "scheduled",
    completedAt: null,
  },
];

let nextVehicleServiceId = 3;
const fallbackVehicleServices: FallbackVehicleService[] = [
  {
    id: 1,
    companyId: 1,
    vehicleId: 1,
    vehiclePlate: "BRA2E19",
    driverName: "Carlos Eduardo Silva",
    serviceType: "oil_change",
    description: "Troca preventiva de óleo e filtro",
    occurredAt: "2026-10-10",
    odometerKm: 42000,
  },
  {
    id: 2,
    companyId: 1,
    vehicleId: 2,
    vehiclePlate: "FLT3M20",
    driverName: "Mariana Souza Santos",
    serviceType: "brake_pads",
    description: "Substituição de pastilhas de freio",
    occurredAt: "2026-11-05",
    odometerKm: 38000,
  },
];

let nextOdometerReadingId = 2;
const fallbackOdometerReadings: FallbackOdometerReading[] = [
  {
    id: 1,
    companyId: 1,
    vehicleId: 1,
    vehiclePlate: "BRA2E19",
    driverName: "Carlos Eduardo Silva",
    occurredAt: "2026-11-20",
    odometerKm: 46230,
    distanceKm: 230,
  },
];

function getFallbackVehicleOdometer(vehicleId: number): number | null {
  const vehicle = fallbackVehicles.find((v) => v.id === vehicleId);
  if (vehicle) return vehicle.currentOdometerKm;
  return fallbackVehicleOdometers.get(vehicleId) ?? null;
}

export function fallbackPreventiveMaintenance(companyId: number) {
  const compVehicles = fallbackVehicles
    .filter((v) => v.companyId === companyId)
    .sort((a, b) => a.plate.localeCompare(b.plate));
  return {
    vehicles: compVehicles.map((v) => ({
      id: v.id,
      plate: v.plate,
      make: v.make,
      model: v.model,
      currentOdometerKm: getFallbackVehicleOdometer(v.id),
    })),
    plans: fallbackPreventivePlans
      .filter((p) => p.companyId === companyId)
      .sort((a, b) => a.vehiclePlate.localeCompare(b.vehiclePlate) || a.serviceType.localeCompare(b.serviceType))
      .map(({ companyId: _cid, ...rest }) => rest),
    services: fallbackVehicleServices
      .filter((s) => s.companyId === companyId)
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || b.id - a.id)
      .map(({ companyId: _cid, ...rest }) => rest),
    readings: fallbackOdometerReadings
      .filter((r) => r.companyId === companyId)
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || b.id - a.id)
      .map(({ companyId: _cid, ...rest }) => rest),
  };
}

export function fallbackSavePreventivePlan(
  companyId: number,
  input: {
    vehicleId: number;
    serviceType: FallbackPreventivePlan["serviceType"];
    nextServiceAt: string;
  },
) {
  const vehicle = fallbackVehicles.find((v) => v.companyId === companyId && v.id === input.vehicleId);
  if (!vehicle) return { kind: "vehicle-not-found" as const };

  const existing = fallbackPreventivePlans.find(
    (p) => p.companyId === companyId && p.vehicleId === input.vehicleId && p.serviceType === input.serviceType,
  );
  if (existing) {
    existing.nextServiceAt = input.nextServiceAt;
    existing.status = "scheduled";
    existing.completedAt = null;
    return { kind: "saved" as const, id: existing.id };
  }

  const created: FallbackPreventivePlan = {
    id: nextPreventivePlanId++,
    companyId,
    vehicleId: vehicle.id,
    vehiclePlate: vehicle.plate,
    serviceType: input.serviceType,
    nextServiceAt: input.nextServiceAt,
    status: "scheduled",
    completedAt: null,
  };
  fallbackPreventivePlans.push(created);
  return { kind: "saved" as const, id: created.id };
}

export function fallbackUpdatePreventivePlanStatus(
  companyId: number,
  planId: number,
  targetColumn: "overdue" | "soon" | "upcoming" | "workshop" | "completed",
) {
  const plan = fallbackPreventivePlans.find((p) => p.companyId === companyId && p.id === planId);
  if (!plan) return { kind: "plan-not-found" as const };

  const todaySp = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  const dateWithOffset = (days: number) => {
    const d = new Date(`${todaySp}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  };

  const vehicle = fallbackVehicles.find((v) => v.companyId === companyId && v.id === plan.vehicleId);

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
    plan.status = "completed";
    plan.completedAt = todaySp;

    const otherInWorkshop = fallbackPreventivePlans.some(
      (p) => p.companyId === companyId && p.vehicleId === plan.vehicleId && p.id !== plan.id && p.status === "in_workshop",
    );
    if (vehicle && vehicle.status === "maintenance" && !otherInWorkshop) {
      vehicle.status = "operational";
    }

    return {
      kind: "updated" as const,
      alreadyCompleted: false,
      id: plan.id,
      status: plan.status,
      nextServiceAt: plan.nextServiceAt,
      completedAt: plan.completedAt,
    };
  }

  if (targetColumn === "workshop") {
    plan.status = "in_workshop";
    plan.completedAt = null;
    if (vehicle && vehicle.status === "operational") {
      vehicle.status = "maintenance";
    }
    return {
      kind: "updated" as const,
      alreadyCompleted: false,
      id: plan.id,
      status: plan.status,
      nextServiceAt: plan.nextServiceAt,
      completedAt: null,
    };
  }

  const offsetDays = targetColumn === "overdue" ? -1 : targetColumn === "soon" ? 3 : 20;
  plan.status = "scheduled";
  plan.nextServiceAt = dateWithOffset(offsetDays);
  plan.completedAt = null;
  return {
    kind: "updated" as const,
    alreadyCompleted: false,
    id: plan.id,
    status: plan.status,
    nextServiceAt: plan.nextServiceAt,
    completedAt: null,
  };
}

export function fallbackCreateOdometerReading(
  companyId: number,
  input: {
    vehicleId: number;
    driverId: number;
    occurredAt: string;
    odometerKm: number;
  },
  responsibleUser = "sistema",
) {
  const vehicle = fallbackVehicles.find((v) => v.companyId === companyId && v.id === input.vehicleId);
  if (!vehicle) return { kind: "vehicle-not-found" as const };

  const driver = fallbackDrivers.find(
    (d) => d.companyId === companyId && d.id === input.driverId && d.status === "active",
  );
  if (!driver) return { kind: "driver-not-found" as const };

  const currentOdometerKm = vehicle.currentOdometerKm;
  if (currentOdometerKm > 0 && input.odometerKm <= currentOdometerKm) {
    return { kind: "odometer-not-increasing" as const, currentOdometerKm };
  }

  const distanceKm = currentOdometerKm === 0 ? null : input.odometerKm - currentOdometerKm;

  const created: FallbackOdometerReading = {
    id: nextOdometerReadingId++,
    companyId,
    vehicleId: vehicle.id,
    vehiclePlate: vehicle.plate,
    driverName: driver.fullName,
    occurredAt: input.occurredAt,
    odometerKm: input.odometerKm,
    distanceKm,
  };
  fallbackOdometerReadings.unshift(created);
  recordFallbackOdometer({
    companyId,
    vehicle,
    newOdometerKm: input.odometerKm,
    operationType: "reading",
    sourceRecordId: created.id,
    responsibleUser,
  });
  return { kind: "saved" as const, id: created.id, distanceKm, odometerKm: created.odometerKm };
}

export function fallbackCreateVehicleService(
  companyId: number,
  input: {
    vehicleId: number;
    driverId: number | null;
    serviceType: FallbackVehicleService["serviceType"];
    description: string | null;
    occurredAt: string;
    odometerKm: number | null;
  },
  responsibleUser = "sistema",
) {
  const vehicle = fallbackVehicles.find((v) => v.companyId === companyId && v.id === input.vehicleId);
  if (!vehicle) return { kind: "vehicle-not-found" as const };

  let driverName: string | null = null;
  if (input.driverId !== null) {
    const driver = fallbackDrivers.find(
      (d) => d.companyId === companyId && d.id === input.driverId && d.status === "active",
    );
    if (!driver) return { kind: "driver-not-found" as const };
    driverName = driver.fullName;
  }

  const effectiveOdometerKm =
    input.odometerKm === null ? null : Math.max(vehicle.currentOdometerKm, input.odometerKm);

  const created: FallbackVehicleService = {
    id: nextVehicleServiceId++,
    companyId,
    vehicleId: vehicle.id,
    vehiclePlate: vehicle.plate,
    driverName,
    serviceType: input.serviceType,
    description: input.description,
    occurredAt: input.occurredAt,
    odometerKm: effectiveOdometerKm,
  };
  fallbackVehicleServices.unshift(created);
  if (effectiveOdometerKm !== null) {
    recordFallbackOdometer({
      companyId,
      vehicle,
      newOdometerKm: effectiveOdometerKm,
      operationType: "maintenance",
      sourceRecordId: created.id,
      responsibleUser,
      allowUpdate: false,
    });
  }

  // Se existir um lembrete preventivo correspondente para este veículo e tipo de serviço, marca como concluído (UPDATE, sem duplicar)
  const matchingPlan = fallbackPreventivePlans.find(
    (p) => p.companyId === companyId && p.vehicleId === vehicle.id && p.serviceType === input.serviceType,
  );
  if (matchingPlan) {
    matchingPlan.status = "completed";
    matchingPlan.completedAt = input.occurredAt;
  }

  return { kind: "saved" as const, id: created.id };
}

// -------------------------------------------------------------
// Viagens Operacionais em Memória (Fallback)
// -------------------------------------------------------------
export type FallbackTrip = {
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

let nextTripId = 3;
const fallbackTrips: FallbackTrip[] = [
  {
    id: 1,
    companyId: 1,
    vehicleId: 2,
    vehiclePlate: "FLT3M20",
    vehicleModel: "Scania R 450",
    driverId: 1,
    driverName: "Carlos Eduardo Silva",
    departureAt: "2026-11-28T08:00:00.000Z",
    departureKm: 58200,
    destination: "Centro de Distribuição Campinas",
    reason: "Entrega de carga fracionada",
    checklistStatus: "ok",
    departureNotes: "Veículo liberado após checklist pré-saída.",
    returnAt: null,
    returnKm: null,
    distanceKm: null,
    fuelConsumedMl: null,
    fuelDeducted: false,
    returnNotes: null,
    issuesIdentified: null,
    status: "in_progress",
    createdAt: new Date().toISOString(),
  },
  {
    id: 2,
    companyId: 1,
    vehicleId: 1,
    vehiclePlate: "BRA2E19",
    vehicleModel: "Volvo FH 540",
    driverId: 2,
    driverName: "Mariana Souza Santos",
    departureAt: "2026-11-27T07:30:00.000Z",
    departureKm: 46000,
    destination: "Porto de Santos",
    reason: "Transporte de contêiner",
    checklistStatus: "ok",
    departureNotes: null,
    returnAt: "2026-11-27T19:00:00.000Z",
    returnKm: 46230,
    distanceKm: 230,
    fuelConsumedMl: 23000,
    fuelDeducted: true,
    returnNotes: "Viagem finalizada sem intercorrências.",
    issuesIdentified: null,
    status: "completed",
    createdAt: new Date().toISOString(),
  },
];

export function fallbackListTrips(companyId: number): FallbackTrip[] {
  return fallbackTrips
    .filter((t) => t.companyId === companyId)
    .sort((a, b) => b.id - a.id);
}

export function fallbackCreateTrip(
  companyId: number,
  input: {
    vehicleId: number;
    driverId: number;
    departureAt: string;
    departureKm: number;
    destination: string;
    reason: string;
    checklistStatus: "ok" | "with_issues";
    departureNotes?: string;
  },
  responsibleUser = "sistema",
) {
  const vehicle = fallbackVehicles.find((v) => v.companyId === companyId && v.id === input.vehicleId);
  if (!vehicle) return { kind: "vehicle-not-found" as const };
  if (
    vehicle.status !== "operational" &&
    vehicle.status !== "stopped" &&
    vehicle.status !== "maintenance_completed"
  ) {
    return { kind: "vehicle-busy" as const };
  }
  if (input.departureKm < vehicle.currentOdometerKm) {
    return { kind: "odometer-below-current" as const, currentOdometerKm: vehicle.currentOdometerKm };
  }

  const driver = fallbackDrivers.find(
    (d) => d.companyId === companyId && d.id === input.driverId && d.status === "active",
  );
  if (!driver) return { kind: "driver-not-found" as const };

  const newTrip: FallbackTrip = {
    id: nextTripId++,
    companyId,
    vehicleId: vehicle.id,
    vehiclePlate: vehicle.plate,
    vehicleModel: `${vehicle.make} ${vehicle.model}`,
    driverId: driver.id,
    driverName: driver.fullName,
    departureAt: input.departureAt,
    departureKm: input.departureKm,
    destination: input.destination,
    reason: input.reason,
    checklistStatus: input.checklistStatus,
    departureNotes: input.departureNotes ?? null,
    returnAt: null,
    returnKm: null,
    distanceKm: null,
    fuelConsumedMl: null,
    fuelDeducted: false,
    returnNotes: null,
    issuesIdentified: null,
    status: "in_progress",
    createdAt: new Date().toISOString(),
  };

  fallbackTrips.unshift(newTrip);
  vehicle.status = "in_operation";
  recordFallbackOdometer({
    companyId,
    vehicle,
    newOdometerKm: input.departureKm,
    operationType: "trip_departure",
    sourceRecordId: newTrip.id,
    responsibleUser,
  });
  return { kind: "ok" as const, id: newTrip.id };
}

export function fallbackCompleteTrip(
  companyId: number,
  tripId: number,
  input: {
    returnAt: string;
    returnKm: number;
    returnNotes?: string;
    issuesIdentified?: string;
  },
  responsibleUser = "sistema",
) {
  const trip = fallbackTrips.find((t) => t.companyId === companyId && t.id === tripId);
  if (!trip) return { kind: "trip-not-found" as const };
  if (trip.status === "completed" || trip.fuelDeducted) return { kind: "already-completed" as const };
  if (trip.status !== "in_progress") return { kind: "not-in-progress" as const };
  if (input.returnKm < trip.departureKm) return { kind: "invalid-km" as const };
  if (new Date(input.returnAt).getTime() < new Date(trip.departureAt).getTime()) {
    return { kind: "invalid-return-date" as const };
  }

  const vehicle = fallbackVehicles.find((v) => v.companyId === companyId && v.id === trip.vehicleId);
  const distanceKm = input.returnKm - trip.departureKm;
  const effectiveKmpl = vehicle && vehicle.averageConsumptionKmpl > 0 ? vehicle.averageConsumptionKmpl : 10;
  const fuelConsumedMl = distanceKm > 0 ? Math.round((distanceKm / effectiveKmpl) * 1000) : 0;
  const remainingFuelBalanceMl = Math.max(0, (vehicle?.fuelBalanceMl ?? 0) - fuelConsumedMl);

  trip.returnAt = input.returnAt;
  trip.returnKm = input.returnKm;
  trip.distanceKm = distanceKm;
  trip.fuelConsumedMl = fuelConsumedMl;
  trip.fuelDeducted = true;
  trip.returnNotes = input.returnNotes ?? null;
  trip.issuesIdentified = input.issuesIdentified ?? null;
  trip.status = "completed";

  if (vehicle) {
    vehicle.fuelBalanceMl = remainingFuelBalanceMl;
    if (vehicle.status === "in_operation") {
      vehicle.status = "operational";
    }
    recordFallbackOdometer({
      companyId,
      vehicle,
      newOdometerKm: input.returnKm,
      operationType: "trip_return",
      sourceRecordId: tripId,
      responsibleUser,
    });
  }

  fallbackOdometerReadings.unshift({
    id: nextOdometerReadingId++,
    companyId,
    vehicleId: trip.vehicleId,
    vehiclePlate: trip.vehiclePlate,
    driverName: trip.driverName,
    occurredAt: new Date(input.returnAt).toISOString().slice(0, 10),
    odometerKm: input.returnKm,
    distanceKm,
  });

  return { kind: "ok" as const, distanceKm, fuelConsumedMl, remainingFuelBalanceMl };
}

// ==========================================
// Registros de Manutenção em Memória (Fallback)
// ==========================================
export type FallbackMaintenanceRecord = {
  id: number;
  companyId: number;
  vehicleId: number;
  vehiclePlate: string;
  problem: string;
  responsible: string;
  dueAt: string | null;
  partsUsed: string | null;
  status: "open" | "in_progress" | "waiting_part" | "waiting_service" | "completed";
  occurredAt: string;
  startedAt: string;
  completedAt: string | null;
};

const fallbackMaintenanceRecords: FallbackMaintenanceRecord[] = [
  {
    id: 1,
    companyId: 1,
    vehicleId: 1,
    vehiclePlate: "BRA2E19",
    problem: "Troca preventiva de óleo 15W40, filtros de lubrificação e inspeção de correias",
    responsible: "Carlos Mendes (Oficina Central)",
    dueAt: "2026-11-20",
    partsUsed: "Óleo 15W40 Sintético (20L), Filtro de Óleo Original, Filtro Separador",
    status: "completed",
    occurredAt: "2026-11-10",
    startedAt: "2026-11-10",
    completedAt: "2026-11-10",
  },
  {
    id: 2,
    companyId: 1,
    vehicleId: 2,
    vehiclePlate: "FLT3M20",
    problem: "Substituição de pastilhas de freio dianteiras e sangria do sistema pneumático",
    responsible: "Roberto Lima (Mecânica Rápida)",
    dueAt: "2026-11-25",
    partsUsed: "Jogo Pastilhas Freio Dianteiro, Fluido DOT4, Sensor Desgaste",
    status: "completed",
    occurredAt: "2026-11-05",
    startedAt: "2026-11-05",
    completedAt: "2026-11-06",
  },
  {
    id: 3,
    companyId: 1,
    vehicleId: 3,
    vehiclePlate: "ADM4K21",
    problem: "Superaquecimento no sistema de arrefecimento e vazamento na válvula termostática",
    responsible: "Concessionária Mercedes-Benz",
    dueAt: "2026-11-26",
    partsUsed: "Válvula Termostática, Mangueira Radiador, Aditivo Orgânico (10L)",
    status: "in_progress",
    occurredAt: "2026-11-18",
    startedAt: "2026-11-18",
    completedAt: null,
  },
  {
    id: 4,
    companyId: 1,
    vehicleId: 4,
    vehiclePlate: "VHC5J22",
    problem: "Falha intermitente no alternador e queda de tensão nas baterias de partida",
    responsible: "Auto Elétrica Diesel Pro",
    dueAt: "2026-12-03",
    partsUsed: "Regulador de Voltagem 24V, Correia Poly-V",
    status: "waiting_part",
    occurredAt: "2026-11-27",
    startedAt: "2026-11-27",
    completedAt: null,
  },
  {
    id: 5,
    companyId: 1,
    vehicleId: 5,
    vehiclePlate: "TRK1A01",
    problem: "Folga na barra de direção e necessidade de alinhamento/balanceamento do eixo dianteiro",
    responsible: "Centro Automotivo Truck Center",
    dueAt: "2026-12-06",
    partsUsed: "Terminal de Direção Direito, Kit Buchas Estabilizador",
    status: "open",
    occurredAt: "2026-11-29",
    startedAt: "2026-11-29",
    completedAt: null,
  },
  {
    id: 6,
    companyId: 1,
    vehicleId: 1,
    vehiclePlate: "BRA2E19",
    problem: "Calibração de tacógrafo e revisão preventiva de iluminação de sinalização",
    responsible: "Oficina Interna - Box 02",
    dueAt: "2026-12-08",
    partsUsed: "Lâmpadas LED 24V, Selo Inmetro Tacógrafo",
    status: "waiting_service",
    occurredAt: "2026-11-30",
    startedAt: "2026-11-30",
    completedAt: null,
  },
];

let nextMaintenanceRecordId = 7;

export function fallbackListMaintenanceRecords(companyId: number): FallbackMaintenanceRecord[] {
  return fallbackMaintenanceRecords
    .filter((r) => r.companyId === companyId)
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || b.id - a.id);
}

function syncFallbackVehicleStatusFromMaintenance(companyId: number, vehicle: FallbackVehicle) {
  const openRecords = fallbackMaintenanceRecords.filter(
    (r) => r.companyId === companyId && r.vehicleId === vehicle.id && r.status !== "completed",
  );
  if (openRecords.length === 0) {
    vehicle.status = "maintenance_completed";
  } else if (openRecords.some((r) => r.status === "waiting_part")) {
    vehicle.status = "waiting_part";
  } else if (openRecords.some((r) => r.status === "waiting_service")) {
    vehicle.status = "waiting_service";
  } else {
    vehicle.status = "maintenance";
  }
}

export function fallbackCreateMaintenanceRecord(
  companyId: number,
  input: {
    vehicleId: number;
    problem: string;
    responsible: string;
    status: "open" | "in_progress" | "waiting_part" | "waiting_service" | "completed";
    occurredAt: string;
    dueAt?: string | null;
    partsUsed?: string | null;
    startedAt?: string | null;
    completedAt?: string | null;
  },
) {
  const vehicle = fallbackVehicles.find((v) => v.companyId === companyId && v.id === input.vehicleId);
  if (!vehicle) return null;

  const newRecord: FallbackMaintenanceRecord = {
    id: nextMaintenanceRecordId++,
    companyId,
    vehicleId: input.vehicleId,
    vehiclePlate: vehicle.plate,
    problem: input.problem,
    responsible: input.responsible,
    status: input.status,
    occurredAt: input.occurredAt,
    dueAt: input.dueAt ?? null,
    partsUsed: input.partsUsed ?? null,
    startedAt: input.startedAt ?? input.occurredAt,
    completedAt: input.completedAt ?? null,
  };

  fallbackMaintenanceRecords.unshift(newRecord);
  syncFallbackVehicleStatusFromMaintenance(companyId, vehicle);

  return { id: newRecord.id };
}

export function fallbackUpdateMaintenanceRecord(
  companyId: number,
  recordId: number,
  input: {
    vehicleId: number;
    problem: string;
    responsible: string;
    status: "open" | "in_progress" | "waiting_part" | "waiting_service" | "completed";
    occurredAt: string;
    dueAt?: string | null;
    partsUsed?: string | null;
    startedAt?: string | null;
    completedAt?: string | null;
  },
) {
  const record = fallbackMaintenanceRecords.find((r) => r.companyId === companyId && r.id === recordId);
  if (!record) return { kind: "record-not-found" as const };
  if (record.vehicleId !== input.vehicleId) return { kind: "vehicle-mismatch" as const };

  const vehicle = fallbackVehicles.find((v) => v.companyId === companyId && v.id === input.vehicleId);
  if (!vehicle) return { kind: "vehicle-not-found" as const };

  record.problem = input.problem;
  record.responsible = input.responsible;
  record.status = input.status;
  record.occurredAt = input.occurredAt;
  record.dueAt = input.dueAt ?? null;
  record.partsUsed = input.partsUsed ?? null;
  record.startedAt = input.startedAt ?? record.startedAt ?? input.occurredAt;
  record.completedAt = input.completedAt ?? null;

  syncFallbackVehicleStatusFromMaintenance(companyId, vehicle);

  return { kind: "updated" as const };
}

// ==========================================
// Sessões de IA & Chat em Memória (Fallback)
// ==========================================
export type FallbackChatMessage = {
  id: number;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
};

export type FallbackChatSession = {
  id: number;
  companyId: number;
  userId: number;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: FallbackChatMessage[];
};

let nextChatMessageId = 3;

const fallbackChatSessions: FallbackChatSession[] = [
  {
    id: 1,
    companyId: 1,
    userId: 1,
    title: "Plano de Manutenção Preventiva",
    createdAt: new Date(Date.now() - 3600000).toISOString(),
    updatedAt: new Date(Date.now() - 1800000).toISOString(),
    messages: [
      {
        id: 1,
        role: "user",
        content: "Como organizar a rotina de manutenção preventiva?",
        createdAt: new Date(Date.now() - 3600000).toISOString(),
      },
      {
        id: 2,
        role: "assistant",
        content:
          "Para organizar a rotina de manutenção preventiva:\n\n1. **Defina intervalos base**: Estabeleça revisões por quilometragem (ex: a cada 10.000 km) ou tempo (a cada 6 meses).\n2. **Priorize itens críticos**: Freios, pneus, suspensão e troca de óleo/filtros.\n3. **Utilize checklists pré-viagem**: O motorista reporta avarias antes da saída.\n4. **Monitore indicadores**: Acompanhe o MTBF (tempo médio entre falhas) e o custo de manutenção por km rodado.",
        createdAt: new Date(Date.now() - 3590000).toISOString(),
      },
    ],
  },
];

let nextChatSessionId = 2;

export function fallbackListChatSessions(companyId: number, userId: number) {
  return fallbackChatSessions
    .filter((s) => s.companyId === companyId && s.userId === userId)
    .map((s) => ({
      id: s.id,
      title: s.title,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
    }))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function fallbackCreateChatSession(companyId: number, userId: number, title: string) {
  const newSession: FallbackChatSession = {
    id: nextChatSessionId++,
    companyId,
    userId,
    title,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    messages: [],
  };
  fallbackChatSessions.unshift(newSession);
  return {
    id: newSession.id,
    title: newSession.title,
    createdAt: newSession.createdAt,
    updatedAt: newSession.updatedAt,
  };
}

export function fallbackGetChatSession(companyId: number, userId: number, sessionId: number) {
  const session = fallbackChatSessions.find(
    (s) => s.companyId === companyId && s.userId === userId && s.id === sessionId,
  );
  if (!session) return null;
  return {
    id: session.id,
    title: session.title,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
    messages: session.messages,
  };
}

export function fallbackDeleteChatSession(companyId: number, userId: number, sessionId: number) {
  const index = fallbackChatSessions.findIndex(
    (s) => s.companyId === companyId && s.userId === userId && s.id === sessionId,
  );
  if (index === -1) return false;
  fallbackChatSessions.splice(index, 1);
  return true;
}

export function fallbackSaveChatExchange(
  companyId: number,
  userId: number,
  sessionId: number,
  userMessage: string,
  assistantMessage: string,
) {
  const session = fallbackChatSessions.find(
    (s) => s.companyId === companyId && s.userId === userId && s.id === sessionId,
  );
  if (!session) return;
  const nowIso = new Date().toISOString();
  session.messages.push({ id: nextChatMessageId++, role: "user", content: userMessage, createdAt: nowIso });
  session.messages.push({ id: nextChatMessageId++, role: "assistant", content: assistantMessage, createdAt: nowIso });
  session.updatedAt = nowIso;
}

// ==========================================
// Exportações, Alertas CNH, Contato & Cancelamento de Viagem (Fallback)
// ==========================================
export function fallbackExportData(companyId: number, type: "vehicles" | "drivers") {
  if (type === "vehicles") {
    const statuses: Record<FallbackVehicle["status"], string> = {
      operational: "Disponível",
      in_operation: "Em operação",
      stopped: "Parado",
      maintenance: "Em manutenção",
      waiting_part: "Aguardando peça",
      waiting_service: "Aguardando serviço",
      maintenance_completed: "Manutenção finalizada",
      inactive: "Inativo",
    };
    const items = fallbackVehicles
      .filter((v) => v.companyId === companyId)
      .sort((a, b) => a.plate.localeCompare(b.plate) || a.id - b.id);
    return {
      title: "Veículos",
      columns: ["ID", "Placa", "Marca", "Modelo", "Ano", "Status"],
      rows: items.map((item) => [
        item.id,
        item.plate,
        item.make,
        item.model,
        item.year,
        statuses[item.status],
      ]),
    };
  }

  const items = fallbackDrivers
    .filter((d) => d.companyId === companyId)
    .sort((a, b) => a.fullName.localeCompare(b.fullName) || a.id - b.id);
  return {
    title: "Motoristas",
    columns: ["ID", "Nome", "CPF", "CNH", "Categoria", "Validade CNH", "Telefone", "Status"],
    rows: items.map((item) => [
      item.id,
      item.fullName,
      item.cpf,
      item.licenseNumber,
      item.licenseCategory,
      item.licenseExpiresAt,
      item.phone,
      item.status === "active" ? "Ativo" : "Inativo",
    ]),
  };
}

export function fallbackDriverLicenseAlerts(companyId: number) {
  const todaySp = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  const limit = new Date(`${todaySp}T00:00:00Z`);
  limit.setUTCDate(limit.getUTCDate() + 30);
  const limitIso = limit.toISOString().slice(0, 10);

  return fallbackDrivers
    .filter((d) => d.companyId === companyId && d.status === "active" && d.licenseExpiresAt <= limitIso)
    .map((d) => ({
      id: d.id,
      name: d.fullName,
      dueAt: d.licenseExpiresAt,
    }));
}

const fallbackContactRequests: {
  id: number;
  name: string;
  email: string;
  companyName: string | null;
  message: string;
  createdAt: string;
}[] = [];
let nextContactRequestId = 1;

export function fallbackSaveContactRequest(input: {
  name: string;
  email: string;
  companyName: string | null;
  message: string;
}) {
  const created = {
    id: nextContactRequestId++,
    ...input,
    createdAt: new Date().toISOString(),
  };
  fallbackContactRequests.unshift(created);
  return { id: created.id };
}

export function fallbackCancelTrip(companyId: number, tripId: number) {
  const trip = fallbackTrips.find((t) => t.companyId === companyId && t.id === tripId);
  if (!trip) return { kind: "trip-not-found" as const };
  if (trip.status !== "in_progress") return { kind: "not-in-progress" as const };

  trip.status = "cancelled";
  const vehicle = fallbackVehicles.find((v) => v.companyId === companyId && v.id === trip.vehicleId);
  if (vehicle && vehicle.status === "in_operation") {
    vehicle.status = "operational";
  }
  return { kind: "ok" as const };
}

// ==========================================
// Abastecimentos em Memória (Fallback)
// ==========================================
export type FallbackFuelRecord = {
  id: number;
  companyId: number;
  vehicleId: number;
  vehiclePlate: string;
  driverName: string;
  litersMilliliters: number;
  amountCents: number;
  occurredAt: string;
  odometerKm: number;
  station: string | null;
  route: string;
  consumptionKmpl: number | null;
  historicalAverageKmpl: number | null;
};

const fallbackFuelRecords: FallbackFuelRecord[] = [
  {
    id: 1,
    companyId: 1,
    vehicleId: 1,
    vehiclePlate: "BRA2E19",
    driverName: "Carlos Eduardo Silva",
    litersMilliliters: 55000,
    amountCents: 32500,
    occurredAt: "2026-11-20",
    odometerKm: 54800,
    station: "Posto Ipiranga Rota 101",
    route: "São Paulo x Campinas",
    consumptionKmpl: 9.8,
    historicalAverageKmpl: 10.2,
  },
  {
    id: 2,
    companyId: 1,
    vehicleId: 2,
    vehiclePlate: "FLT3M20",
    driverName: "Mariana Souza Santos",
    litersMilliliters: 48000,
    amountCents: 28400,
    occurredAt: "2026-11-18",
    odometerKm: 42100,
    station: "Auto Posto Shell Graal",
    route: "Entrega Expressa Interior",
    consumptionKmpl: 11.2,
    historicalAverageKmpl: 11.5,
  },
];

let nextFuelRecordId = 3;

export function fallbackListFuelRecords(companyId: number) {
  return fallbackFuelRecords
    .filter((r) => r.companyId === companyId)
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || b.id - a.id);
}

export function fallbackCreateFuelRecord(
  companyId: number,
  input: {
    vehicleId: number;
    driverId: number;
    litersMilliliters: number;
    amountCents: number;
    occurredAt: string;
    odometerKm: number;
    station: string | null;
    route: string;
  },
  responsibleUser = "sistema",
) {
  const vehicle = fallbackVehicles.find((v) => v.companyId === companyId && v.id === input.vehicleId);
  const driver = fallbackDrivers.find(
    (d) => d.companyId === companyId && d.id === input.driverId && d.status === "active",
  );
  if (!vehicle || !driver) return { kind: "reference-not-found" as const };

  if (input.odometerKm < vehicle.currentOdometerKm) {
    return { kind: "odometer-below-current" as const, currentOdometerKm: vehicle.currentOdometerKm };
  }

  const previousRecords = fallbackFuelRecords
    .filter((r) => r.companyId === companyId && r.vehicleId === input.vehicleId)
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || b.id - a.id);
  const lastRecord = previousRecords[0];

  if (lastRecord && input.occurredAt < lastRecord.occurredAt) {
    return { kind: "date-out-of-order" as const };
  }
  if (lastRecord && input.odometerKm <= lastRecord.odometerKm) {
    return { kind: "odometer-not-increasing" as const };
  }

  const rawKmpl = lastRecord
    ? (input.odometerKm - lastRecord.odometerKm) / (input.litersMilliliters / 1000)
    : null;
  const consumptionKmpl = sanitizeConsumptionKmpl(rawKmpl);

  const validHistory = previousRecords
    .map((r) => sanitizeConsumptionKmpl(r.consumptionKmpl))
    .filter((v): v is number => v !== null);
  const historicalAverageKmpl =
    validHistory.length > 0
      ? Math.round((validHistory.reduce((acc, v) => acc + v, 0) / validHistory.length) * 100) / 100
      : null;

  // Atualiza saldo de combustível disponível (+ litros abastecidos)
  vehicle.fuelBalanceMl += input.litersMilliliters;

  const newRecord: FallbackFuelRecord = {
    id: nextFuelRecordId++,
    companyId,
    vehicleId: input.vehicleId,
    vehiclePlate: vehicle.plate,
    driverName: driver.fullName,
    litersMilliliters: input.litersMilliliters,
    amountCents: input.amountCents,
    occurredAt: input.occurredAt,
    odometerKm: input.odometerKm,
    station: input.station,
    route: input.route,
    consumptionKmpl,
    historicalAverageKmpl,
  };

  fallbackFuelRecords.unshift(newRecord);
  recordFallbackOdometer({
    companyId,
    vehicle,
    newOdometerKm: input.odometerKm,
    operationType: "fuel",
    sourceRecordId: newRecord.id,
    responsibleUser,
  });
  return { kind: "ok" as const, id: newRecord.id };
}

export function fallbackFuelSummary(companyId: number): FleetFuelSummary {
  const companyVehicles = fallbackVehicles
    .filter((v) => v.companyId === companyId)
    .sort((a, b) => a.plate.localeCompare(b.plate));

  let fleetMeasuredDistanceKm = 0;
  let fleetMeasuredLiters = 0;
  let totalFueledMl = 0;
  let totalConsumedMl = 0;
  let totalFuelBalanceMl = 0;
  let totalSpentCents = 0;

  const vehiclesSummary: VehicleFuelBalanceSummary[] = companyVehicles.map((v) => {
    const vFuel = fallbackFuelRecords
      .filter((r) => r.companyId === companyId && r.vehicleId === v.id)
      .sort((a, b) => a.odometerKm - b.odometerKm || a.id - b.id);
    const vTrips = fallbackTrips.filter(
      (t) => t.companyId === companyId && t.vehicleId === v.id && t.status === "completed",
    );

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

    let validFuelDistanceKm = 0;
    let validFuelLiters = 0;
    for (const r of vFuel) {
      const kmpl = sanitizeConsumptionKmpl(r.consumptionKmpl);
      if (kmpl !== null) {
        const liters = r.litersMilliliters / 1000;
        validFuelDistanceKm += kmpl * liters;
        validFuelLiters += liters;
      }
    }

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

    const currentOdometerKm = Math.max(v.currentOdometerKm, maxFuelKm, maxTripKm, getFallbackVehicleOdometer(v.id) ?? 0);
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
    vehicles: vehiclesSummary,
  };
}

// ==========================================
// Pneus em Memória (Fallback)
// ==========================================
export type FallbackTireEventType =
  | "installation"
  | "problem"
  | "rotation"
  | "inspection"
  | "replacement"
  | "calibration"
  | "repair"
  | "retread"
  | "removal"
  | "discard";

export type FallbackTireEvent = {
  id: number;
  type: FallbackTireEventType;
  position: string | null;
  description: string;
  occurredAt: string;
  odometerKm: number;
};

export type FallbackTire = {
  id: number;
  companyId: number;
  vehicleId: number;
  vehiclePlate: string;
  position: string;
  brand: string;
  model: string | null;
  size: string | null;
  serialCode: string | null;
  expectedLifeKm: number;
  installedAt: string;
  installedOdometerKm: number;
  removedAt: string | null;
  removedOdometerKm: number | null;
  usageKm: number;
  events: FallbackTireEvent[];
};

const fallbackTires: FallbackTire[] = [
  {
    id: 1,
    companyId: 1,
    vehicleId: 1,
    vehiclePlate: "BRA2E19",
    position: "Dianteiro Esquerdo",
    brand: "Michelin",
    model: "X Multi Z",
    size: "295/80 R22.5",
    serialCode: "FM-001",
    expectedLifeKm: 60000,
    installedAt: "2026-06-15",
    installedOdometerKm: 28000,
    removedAt: null,
    removedOdometerKm: null,
    usageKm: 26800,
    events: [
      {
        id: 1,
        type: "installation",
        position: "Dianteiro Esquerdo",
        description: "Instalação inicial do pneu novo (295/80 R22.5)",
        occurredAt: "2026-06-15",
        odometerKm: 28000,
      },
      {
        id: 2,
        type: "calibration",
        position: "Dianteiro Esquerdo",
        description: "Inspeção de sulcos (8,4 mm) e calibragem 110 PSI",
        occurredAt: "2026-10-12",
        odometerKm: 41200,
      },
    ],
  },
  {
    id: 2,
    companyId: 1,
    vehicleId: 1,
    vehiclePlate: "BRA2E19",
    position: "Dianteiro Direito",
    brand: "Michelin",
    model: "X Multi Z",
    size: "295/80 R22.5",
    serialCode: "FM-002",
    expectedLifeKm: 60000,
    installedAt: "2026-06-15",
    installedOdometerKm: 28000,
    removedAt: null,
    removedOdometerKm: null,
    usageKm: 26800,
    events: [
      {
        id: 3,
        type: "installation",
        position: "Dianteiro Direito",
        description: "Instalação inicial do pneu novo (295/80 R22.5)",
        occurredAt: "2026-06-15",
        odometerKm: 28000,
      },
    ],
  },
  {
    id: 3,
    companyId: 1,
    vehicleId: 2,
    vehiclePlate: "FLT3M20",
    position: "Traseiro Esquerdo Externo",
    brand: "Pirelli",
    model: "Formula Driver",
    size: "295/80 R22.5",
    serialCode: "FM-003",
    expectedLifeKm: 60000,
    installedAt: "2026-01-20",
    installedOdometerKm: 9000,
    removedAt: null,
    removedOdometerKm: null,
    usageKm: 49200,
    events: [
      {
        id: 4,
        type: "installation",
        position: "Traseiro Esquerdo Externo",
        description: "Instalação no eixo de tração",
        occurredAt: "2026-01-20",
        odometerKm: 9000,
      },
      {
        id: 5,
        type: "rotation",
        position: "Traseiro Esquerdo Externo",
        description: "Rodízio preventivo e balanceamento",
        occurredAt: "2026-08-18",
        odometerKm: 39000,
      },
    ],
  },
];

let nextTireId = 4;
let nextTireEventId = 6;

export function fallbackListTires(companyId: number) {
  return fallbackTires
    .filter((t) => t.companyId === companyId)
    .map(({ companyId: _cid, ...rest }) => {
      const currentVehicleKm = getFallbackVehicleOdometer(rest.vehicleId);
      const endOdometer = rest.removedOdometerKm ?? currentVehicleKm ?? rest.installedOdometerKm;
      const computedUsage =
        rest.removedAt !== null
          ? Math.max(0, (rest.removedOdometerKm ?? rest.installedOdometerKm) - rest.installedOdometerKm)
          : Math.max(0, endOdometer - rest.installedOdometerKm);
      return {
        ...rest,
        usageKm: computedUsage,
        events: [...rest.events].sort((a, b) => a.occurredAt.localeCompare(b.occurredAt) || a.id - b.id),
      };
    });
}

export function fallbackCreateTire(
  companyId: number,
  input: {
    vehicleId: number;
    position: string;
    brand: string;
    model?: string | null;
    size?: string | null;
    serialCode?: string | null;
    expectedLifeKm?: number;
    installedAt: string;
    installedOdometerKm: number;
  },
  responsibleUser = "sistema",
) {
  const vehicle = fallbackVehicles.find((v) => v.companyId === companyId && v.id === input.vehicleId);
  if (!vehicle) return { kind: "vehicle-not-found" as const };

  const normalizedSerial = input.serialCode?.trim().toUpperCase() || null;
  if (normalizedSerial) {
    const activeSameSerial = fallbackTires.find(
      (t) =>
        t.companyId === companyId &&
        t.removedAt === null &&
        t.serialCode?.toUpperCase() === normalizedSerial,
    );
    if (activeSameSerial) {
      return { kind: "serial-in-use" as const };
    }
  }

  const currentVehicleKm = getFallbackVehicleOdometer(vehicle.id);
  if (currentVehicleKm !== null && input.installedOdometerKm < currentVehicleKm) {
    return { kind: "odometer-outdated" as const };
  }

  // Marca pneu anterior ativo na mesma posição como substituído (preservando histórico)
  const previousActive = fallbackTires.find(
    (t) =>
      t.companyId === companyId &&
      t.vehicleId === input.vehicleId &&
      t.position.toLowerCase() === input.position.toLowerCase() &&
      t.removedAt === null,
  );
  if (previousActive && input.installedOdometerKm < previousActive.installedOdometerKm) {
    return { kind: "odometer-outdated" as const };
  }

  const fullLabel = [input.brand, input.model, input.size].filter(Boolean).join(" ");

  if (previousActive) {
    previousActive.removedAt = input.installedAt;
    previousActive.removedOdometerKm = input.installedOdometerKm;
    previousActive.usageKm = Math.max(0, input.installedOdometerKm - previousActive.installedOdometerKm);
    previousActive.events.push({
      id: nextTireEventId++,
      type: "replacement",
      position: previousActive.position,
      description: `Substituído por ${fullLabel}.`,
      occurredAt: input.installedAt,
      odometerKm: input.installedOdometerKm,
    });
  }

  if (currentVehicleKm === null || input.installedOdometerKm > currentVehicleKm) {
    fallbackVehicleOdometers.set(vehicle.id, input.installedOdometerKm);
    vehicle.currentOdometerKm = input.installedOdometerKm;
  }

  const newTire: FallbackTire = {
    id: nextTireId++,
    companyId,
    vehicleId: input.vehicleId,
    vehiclePlate: vehicle.plate,
    position: input.position,
    brand: input.brand,
    model: input.model ?? null,
    size: input.size ?? null,
    serialCode: normalizedSerial,
    expectedLifeKm: input.expectedLifeKm ?? 60000,
    installedAt: input.installedAt,
    installedOdometerKm: input.installedOdometerKm,
    removedAt: null,
    removedOdometerKm: null,
    usageKm: 0,
    events: [
      {
        id: nextTireEventId++,
        type: "installation",
        position: input.position,
        description: `Instalação do pneu ${fullLabel} na posição ${input.position}${previousActive ? " (substituição)" : ""}.`,
        occurredAt: input.installedAt,
        odometerKm: input.installedOdometerKm,
      },
    ],
  };

  fallbackTires.unshift(newTire);
  recordFallbackOdometer({
    companyId,
    vehicle,
    newOdometerKm: input.installedOdometerKm,
    operationType: "tire_installation",
    sourceRecordId: newTire.id,
    responsibleUser,
    allowUpdate: false,
  });
  return { kind: "ok" as const, id: newTire.id };
}

export function fallbackCreateTireEvent(
  companyId: number,
  tireId: number,
  input: {
    type: FallbackTireEventType;
    description: string;
    occurredAt: string;
    odometerKm: number;
    targetPosition?: string | null;
  },
  responsibleUser = "sistema",
) {
  const tire = fallbackTires.find((t) => t.companyId === companyId && t.id === tireId);
  if (!tire) return { kind: "tire-not-found" as const };
  if (tire.removedAt !== null) return { kind: "tire-removed" as const };
  if (input.occurredAt < tire.installedAt || input.odometerKm < tire.installedOdometerKm) {
    return { kind: "event-before-installation" as const };
  }

  const vehicle = fallbackVehicles.find((v) => v.companyId === companyId && v.id === tire.vehicleId);
  const currentVehicleKm = getFallbackVehicleOdometer(tire.vehicleId);
  if (currentVehicleKm === null || input.odometerKm > currentVehicleKm) {
    fallbackVehicleOdometers.set(tire.vehicleId, input.odometerKm);
    if (vehicle) vehicle.currentOdometerKm = input.odometerKm;
  }

  let recordedPosition = tire.position;

  if (input.type === "rotation" && input.targetPosition && input.targetPosition !== tire.position) {
    const targetPos = input.targetPosition;
    const otherTire = fallbackTires.find(
      (t) =>
        t.companyId === companyId &&
        t.vehicleId === tire.vehicleId &&
        t.id !== tire.id &&
        t.removedAt === null &&
        t.position.toLowerCase() === targetPos.toLowerCase(),
    );
    const oldPos = tire.position;
    tire.position = targetPos;
    if (otherTire) {
      otherTire.position = oldPos;
      otherTire.events.push({
        id: nextTireEventId++,
        type: "rotation",
        position: oldPos,
        description: `Rodízio: movido de ${targetPos} para ${oldPos} (${input.description}).`,
        occurredAt: input.occurredAt,
        odometerKm: input.odometerKm,
      });
    }
    recordedPosition = `${oldPos} → ${targetPos}`;
  }

  if (input.type === "removal" || input.type === "discard") {
    tire.removedAt = input.occurredAt;
    tire.removedOdometerKm = input.odometerKm;
    tire.usageKm = Math.max(0, input.odometerKm - tire.installedOdometerKm);
  }

  const createdEvent: FallbackTireEvent = {
    id: nextTireEventId++,
    type: input.type,
    position: recordedPosition,
    description: input.description,
    occurredAt: input.occurredAt,
    odometerKm: input.odometerKm,
  };
  tire.events.push(createdEvent);
  if (tire.removedAt === null && input.odometerKm > tire.installedOdometerKm) {
    tire.usageKm = Math.max(0, input.odometerKm - tire.installedOdometerKm);
  }
  if (vehicle) {
    recordFallbackOdometer({
      companyId,
      vehicle,
      newOdometerKm: input.odometerKm,
      operationType: "tire_event",
      sourceRecordId: createdEvent.id,
      responsibleUser,
      allowUpdate: false,
    });
  }
  return { kind: "ok" as const, id: createdEvent.id };
}

