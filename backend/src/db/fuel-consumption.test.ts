import { describe, expect, test } from "bun:test";
import {
  fallbackCompleteTrip,
  fallbackCreateDriver,
  fallbackCreateFuelRecord,
  fallbackCreateTrip,
  fallbackCreateVehicle,
  fallbackFuelSummary,
  fallbackGetVehicle,
  fallbackListFuelRecords,
} from "./fallback-store";
import { sanitizeConsumptionKmpl } from "./fuel";

describe("Abastecimento, Saldo de Combustível e Consumo Automático em Rotas", () => {
  const companyId = 9001;

  test("desconta combustível automaticamente ao finalizar rota e impede duplicidade", () => {
    const vehicle = fallbackCreateVehicle(companyId, {
      plate: "TST1A01",
      chassisNumber: null,
      make: "Volvo",
      model: "FH 540",
      year: 2024,
      status: "operational",
      averageConsumptionKmpl: 10,
    });
    const driver = fallbackCreateDriver(companyId, {
      fullName: "Motorista Teste Fluxo",
      cpf: "12345678909",
      licenseNumber: "99887766554",
      licenseCategory: "E",
      licenseExpiresAt: "2029-12-31",
      phone: null,
      status: "active",
    });

    // 1. Abastece 50 L a R$ 6,00/L (R$ 300,00) com hodômetro em 10.000 km
    const fuelRes = fallbackCreateFuelRecord(companyId, {
      vehicleId: vehicle.id,
      driverId: driver.id,
      litersMilliliters: 50_000,
      amountCents: 30_000,
      occurredAt: "2026-12-01",
      odometerKm: 10_000,
      station: "Posto Central",
      route: "Diesel S10 · Base",
    });
    expect(fuelRes.kind).toBe("ok");

    const afterFuel = fallbackGetVehicle(companyId, vehicle.id);
    expect(afterFuel?.fuelBalanceMl).toBe(50_000);
    expect(afterFuel?.currentOdometerKm).toBe(10_000);

    // 2. Inicia rota a partir de 10.000 km e finaliza em 10.100 km (100 km percorridos)
    const depRes = fallbackCreateTrip(companyId, {
      vehicleId: vehicle.id,
      driverId: driver.id,
      departureAt: "2026-12-01T08:00:00.000Z",
      departureKm: 10_000,
      destination: "Campinas",
      reason: "Entrega",
      checklistStatus: "ok",
    });
    expect(depRes.kind).toBe("ok");
    if (depRes.kind !== "ok") return;

    const retRes = fallbackCompleteTrip(companyId, depRes.id, {
      returnAt: "2026-12-01T10:00:00.000Z",
      returnKm: 10_100,
    });
    expect(retRes).toEqual({
      kind: "ok",
      distanceKm: 100,
      fuelConsumedMl: 10_000, // 100 km / 10 km/L = 10 L
      remainingFuelBalanceMl: 40_000, // 50 L - 10 L = 40 L
    });

    const afterTrip = fallbackGetVehicle(companyId, vehicle.id);
    expect(afterTrip?.fuelBalanceMl).toBe(40_000);
    expect(afterTrip?.currentOdometerKm).toBe(10_100);
    expect(afterTrip?.status).toBe("operational");

    // 3. Tentar finalizar novamente a mesma rota NÃO pode descontar nem somar km de novo
    const duplicateRes = fallbackCompleteTrip(companyId, depRes.id, {
      returnAt: "2026-12-01T11:00:00.000Z",
      returnKm: 10_200,
    });
    expect(duplicateRes.kind).toBe("already-completed");
    expect(fallbackGetVehicle(companyId, vehicle.id)?.fuelBalanceMl).toBe(40_000);
    expect(fallbackGetVehicle(companyId, vehicle.id)?.currentOdometerKm).toBe(10_100);
  });

  test("calcula indicadores reais da frota com múltiplos veículos e protege contra salto irreal de hodômetro", () => {
    const companyMulti = 9002;
    const v1 = fallbackCreateVehicle(companyMulti, {
      plate: "TST2B01",
      chassisNumber: null,
      make: "Scania",
      model: "R 450",
      year: 2023,
      status: "operational",
      averageConsumptionKmpl: 10,
    });
    const v2 = fallbackCreateVehicle(companyMulti, {
      plate: "TST2B02",
      chassisNumber: null,
      make: "Mercedes",
      model: "Actros",
      year: 2023,
      status: "operational",
      averageConsumptionKmpl: 8,
    });
    const driver = fallbackCreateDriver(companyMulti, {
      fullName: "Condutor Frota Multi",
      cpf: "52998224725",
      licenseNumber: "11223344556",
      licenseCategory: "E",
      licenseExpiresAt: "2029-12-31",
      phone: null,
      status: "active",
    });

    // Veículo 1: abastece 50 L (R$ 300), faz rota de 100 km -> consome 10 L, sobram 40 L
    fallbackCreateFuelRecord(companyMulti, {
      vehicleId: v1.id,
      driverId: driver.id,
      litersMilliliters: 50_000,
      amountCents: 30_000,
      occurredAt: "2026-12-01",
      odometerKm: 20_000,
      station: "Posto A",
      route: "Diesel S10",
    });
    const t1 = fallbackCreateTrip(companyMulti, {
      vehicleId: v1.id,
      driverId: driver.id,
      departureAt: "2026-12-01T08:00:00.000Z",
      departureKm: 20_000,
      destination: "Santos",
      reason: "Carga",
      checklistStatus: "ok",
    });
    if (t1.kind === "ok") {
      fallbackCompleteTrip(companyMulti, t1.id, {
        returnAt: "2026-12-01T12:00:00.000Z",
        returnKm: 20_100,
      });
    }

    // Veículo 2: abastece 80 L (R$ 480) e depois registra um salto absurdo de hodômetro (170.589 -> 1.711.869)
    // e faz rota de 160 km -> consome 20 L (160 / 8)
    fallbackCreateFuelRecord(companyMulti, {
      vehicleId: v2.id,
      driverId: driver.id,
      litersMilliliters: 45_000,
      amountCents: 27_000,
      occurredAt: "2026-12-01",
      odometerKm: 170_589,
      station: "Posto B",
      route: "Diesel S10",
    });
    fallbackCreateFuelRecord(companyMulti, {
      vehicleId: v2.id,
      driverId: driver.id,
      litersMilliliters: 35_000,
      amountCents: 21_000,
      occurredAt: "2026-12-02",
      odometerKm: 1_711_869,
      station: "Posto B",
      route: "Diesel S10",
    });

    // O registro com salto absurdo NÃO pode gerar 44.036,6 km/L
    const recordsV2 = fallbackListFuelRecords(companyMulti).filter((r) => r.vehicleId === v2.id);
    expect(recordsV2[0]?.consumptionKmpl).toBeNull();
    expect(sanitizeConsumptionKmpl(44036.6)).toBeNull();

    const t2 = fallbackCreateTrip(companyMulti, {
      vehicleId: v2.id,
      driverId: driver.id,
      departureAt: "2026-12-02T08:00:00.000Z",
      departureKm: 1_711_869,
      destination: "Sorocaba",
      reason: "Entrega",
      checklistStatus: "ok",
    });
    if (t2.kind === "ok") {
      fallbackCompleteTrip(companyMulti, t2.id, {
        returnAt: "2026-12-02T12:00:00.000Z",
        returnKm: 1_712_029, // +160 km
      });
    }

    const summary = fallbackFuelSummary(companyMulti);
    expect(summary.totalFueledLiters).toBe(130); // 50 + 45 + 35
    expect(summary.totalConsumedLiters).toBe(30); // 10 + 20
    expect(summary.totalFuelBalanceLiters).toBe(100); // 40 + 60
    expect(summary.totalSpentCents).toBe(78_000); // R$ 780,00
    expect(summary.averagePricePerLiterCents).toBe(600); // R$ 6,00/L
    // Média ponderada real da frota: (100 + 160) / (10 + 20) = 260 / 30 = 8.67 km/L (nunca 14.685 km/L!)
    expect(summary.fleetAverageKmpl).toBe(8.67);
  });
});
