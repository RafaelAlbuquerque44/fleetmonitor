import { describe, expect, test } from "bun:test";
import {
  fallbackCompleteTrip,
  fallbackCorrectVehicleOdometer,
  fallbackCreateDriver,
  fallbackCreateFuelRecord,
  fallbackCreateTrip,
  fallbackCreateVehicle,
  fallbackCreateVehicleService,
  fallbackGetVehicle,
  fallbackListVehicleOdometerHistory,
  fallbackUpdateVehicle,
} from "./fallback-store";

describe("Controle Centralizado de Quilometragem (Hodômetro Único + Histórico Permanente)", () => {
  const companyId = 9501;

  test("executa o fluxo completo AZN1Z23 (50.000 -> 50.150 -> 50.200 -> 50.450 -> manutenção -> 50.500 -> correção auditada)", () => {
    // Cadastro com quilometragem inicial obrigatória: 50.000 km
    const vehicle = fallbackCreateVehicle(
      companyId,
      {
        plate: "AZN1Z23",
        chassisNumber: "9BWAZN1Z23ODOM001",
        make: "Volvo",
        model: "FH 540",
        year: 2024,
        status: "operational",
        initialOdometerKm: 50_000,
        averageConsumptionKmpl: 10,
      },
      "admin@fleetmonitor.com",
    );
    expect(vehicle.currentOdometerKm).toBe(50_000);

    // Proteção: edição cadastral NÃO pode sobrescrever o hodômetro
    const edited = fallbackUpdateVehicle(companyId, vehicle.id, {
      plate: "AZN1Z23",
      chassisNumber: "9BWAZN1Z23ODOM001",
      make: "Volvo",
      model: "FH 540 Globetrotter",
      year: 2024,
      status: "operational",
      initialOdometerKm: 12_000,
    });
    expect(edited?.currentOdometerKm).toBe(50_000);

    const driver = fallbackCreateDriver(companyId, {
      fullName: "Condutor Central KM",
      cpf: "11144477735",
      licenseNumber: "55443322110",
      licenseCategory: "E",
      licenseExpiresAt: "2029-12-31",
      phone: null,
      status: "active",
    });

    // Bloqueio: abastecimento com km menor que o hodômetro central (50.000) deve falhar
    const invalidFuel = fallbackCreateFuelRecord(
      companyId,
      {
        vehicleId: vehicle.id,
        driverId: driver.id,
        litersMilliliters: 40_000,
        amountCents: 24_000,
        occurredAt: "2026-12-01",
        odometerKm: 49_900,
        station: "Posto A",
        route: "Base",
      },
      "operador@fleetmonitor.com",
    );
    expect(invalidFuel.kind).toBe("odometer-below-current");

    // 1. Primeiro abastecimento: 50.150 km
    const fuel1 = fallbackCreateFuelRecord(
      companyId,
      {
        vehicleId: vehicle.id,
        driverId: driver.id,
        litersMilliliters: 50_000,
        amountCents: 30_000,
        occurredAt: "2026-12-01",
        odometerKm: 50_150,
        station: "Posto Central",
        route: "Diesel S10",
      },
      "operador@fleetmonitor.com",
    );
    expect(fuel1.kind).toBe("ok");
    expect(fallbackGetVehicle(companyId, vehicle.id)?.currentOdometerKm).toBe(50_150);

    // Bloqueio: saída com km inferior ao hodômetro central (50.150) deve falhar
    const invalidDep = fallbackCreateTrip(
      companyId,
      {
        vehicleId: vehicle.id,
        driverId: driver.id,
        departureAt: "2026-12-01T08:00:00.000Z",
        departureKm: 50_100,
        destination: "Campinas",
        reason: "Entrega",
        checklistStatus: "ok",
      },
      "operador@fleetmonitor.com",
    );
    expect(invalidDep.kind).toBe("odometer-below-current");

    // 2. Saída do veículo: 50.200 km
    const dep = fallbackCreateTrip(
      companyId,
      {
        vehicleId: vehicle.id,
        driverId: driver.id,
        departureAt: "2026-12-01T08:00:00.000Z",
        departureKm: 50_200,
        destination: "Campinas",
        reason: "Entrega",
        checklistStatus: "ok",
      },
      "operador@fleetmonitor.com",
    );
    expect(dep.kind).toBe("ok");
    if (dep.kind !== "ok") return;
    expect(fallbackGetVehicle(companyId, vehicle.id)?.currentOdometerKm).toBe(50_200);

    // 3. Retorno da viagem: 50.450 km (250 km percorridos)
    const ret = fallbackCompleteTrip(
      companyId,
      dep.id,
      {
        returnAt: "2026-12-01T14:00:00.000Z",
        returnKm: 50_450,
      },
      "operador@fleetmonitor.com",
    );
    expect(ret.kind).toBe("ok");
    if (ret.kind === "ok") {
      expect(ret.distanceKm).toBe(250);
    }
    expect(fallbackGetVehicle(companyId, vehicle.id)?.currentOdometerKm).toBe(50_450);

    // 4. Manutenção preventiva: registra 50.450 km (não altera hodômetro de forma independente)
    const service = fallbackCreateVehicleService(
      companyId,
      {
        vehicleId: vehicle.id,
        driverId: driver.id,
        serviceType: "oil_change",
        description: "Troca de óleo preventiva",
        occurredAt: "2026-12-01",
        odometerKm: 50_450,
      },
      "oficina@fleetmonitor.com",
    );
    expect(service.kind).toBe("saved");
    expect(fallbackGetVehicle(companyId, vehicle.id)?.currentOdometerKm).toBe(50_450);

    // 5. Novo abastecimento: 50.500 km
    const fuel2 = fallbackCreateFuelRecord(
      companyId,
      {
        vehicleId: vehicle.id,
        driverId: driver.id,
        litersMilliliters: 30_000,
        amountCents: 18_000,
        occurredAt: "2026-12-02",
        odometerKm: 50_500,
        station: "Posto Central",
        route: "Diesel S10",
      },
      "operador@fleetmonitor.com",
    );
    expect(fuel2.kind).toBe("ok");
    expect(fallbackGetVehicle(companyId, vehicle.id)?.currentOdometerKm).toBe(50_500);

    // 6. Procedimento auditado de correção de hodômetro
    const correction = fallbackCorrectVehicleOdometer(
      companyId,
      vehicle.id,
      {
        newOdometerKm: 50_480,
        justification: "Ajuste auditado após conferência fotográfica do painel do veículo.",
      },
      "gestor@fleetmonitor.com",
    );
    expect(correction).toEqual({
      kind: "ok",
      previousOdometerKm: 50_500,
      newOdometerKm: 50_480,
    });
    expect(fallbackGetVehicle(companyId, vehicle.id)?.currentOdometerKm).toBe(50_480);

    // Verificar histórico permanente completo (7 operações registradas na ordem mais recente -> inicial)
    const history = fallbackListVehicleOdometerHistory(companyId, vehicle.id);
    expect(history).not.toBeNull();
    expect(history?.length).toBe(7);
    expect(history?.map((h) => h.operationType)).toEqual([
      "correction",
      "fuel",
      "maintenance",
      "trip_return",
      "trip_departure",
      "fuel",
      "initial",
    ]);
    expect(history?.[0]?.responsibleUser).toBe("gestor@fleetmonitor.com");
    expect(history?.[0]?.justification).toContain("conferência fotográfica");
  });
});
