import { describe, expect, test } from "bun:test";
import {
  fallbackCreateOdometerReading,
  fallbackCreateTire,
  fallbackCreateTireEvent,
  fallbackCreateVehicle,
  fallbackListTires,
} from "./fallback-store";

describe("Controle de Pneus — ciclo de vida completo, desgaste automático e histórico permanente", () => {
  const COMPANY_ID = 1;

  test("executa os 8 cenários obrigatórios: instalar, bloquear série duplicada, substituir, rodízio, reparo, desgaste por KM, histórico removido e reload sem duplicidade", () => {
    const vehicle = fallbackCreateVehicle(COMPANY_ID, {
      plate: "PNU9T88",
      chassisNumber: "9BWPNU9T88TEST001",
      make: "Volvo",
      model: "FH 540",
      year: 2024,
      status: "operational",
    });

    // 1. Instalar pneu 1 em Dianteiro Esquerdo
    const install1 = fallbackCreateTire(COMPANY_ID, {
      vehicleId: vehicle.id,
      position: "Dianteiro Esquerdo",
      brand: "Michelin",
      model: "X Multi Z",
      size: "295/80 R22.5",
      serialCode: "FOGO-1001",
      expectedLifeKm: 60000,
      installedAt: "2026-01-10",
      installedOdometerKm: 10000,
    });
    expect(install1.kind).toBe("ok");
    if (install1.kind !== "ok") return;
    const tire1Id = install1.id;

    // Impedir o mesmo pneu (serialCode) em duas posições simultaneamente
    const duplicateSerial = fallbackCreateTire(COMPANY_ID, {
      vehicleId: vehicle.id,
      position: "Dianteiro Direito",
      brand: "Michelin",
      model: "X Multi Z",
      size: "295/80 R22.5",
      serialCode: "FOGO-1001",
      expectedLifeKm: 60000,
      installedAt: "2026-01-10",
      installedOdometerKm: 10000,
    });
    expect(duplicateSerial.kind).toBe("serial-in-use");

    // Instalar pneu 2 em Dianteiro Direito com código diferente
    const install2 = fallbackCreateTire(COMPANY_ID, {
      vehicleId: vehicle.id,
      position: "Dianteiro Direito",
      brand: "Pirelli",
      model: "Formula",
      size: "295/80 R22.5",
      serialCode: "FOGO-1002",
      expectedLifeKm: 60000,
      installedAt: "2026-01-10",
      installedOdometerKm: 10000,
    });
    expect(install2.kind).toBe("ok");
    if (install2.kind !== "ok") return;
    const tire2Id = install2.id;

    // 5. Atualizar quilometragem do veículo (+15.000 km -> 25.000 km) e verificar desgaste automático
    const reading = fallbackCreateOdometerReading(COMPANY_ID, {
      vehicleId: vehicle.id,
      driverId: 1,
      occurredAt: "2026-04-10",
      odometerKm: 25000,
    });
    expect(reading.kind).toBe("saved");

    const afterKmUpdate = fallbackListTires(COMPANY_ID).filter((t) => t.vehicleId === vehicle.id);
    const t1AfterKm = afterKmUpdate.find((t) => t.id === tire1Id);
    const t2AfterKm = afterKmUpdate.find((t) => t.id === tire2Id);
    expect(t1AfterKm?.usageKm).toBe(15000);
    expect(t2AfterKm?.usageKm).toBe(15000);

    // 4. Registrar um reparo no pneu 1
    const repairEvent = fallbackCreateTireEvent(COMPANY_ID, tire1Id, {
      type: "repair",
      description: "Reparo de furo na banda de rodagem (manchão a frio)",
      occurredAt: "2026-04-15",
      odometerKm: 25000,
    });
    expect(repairEvent.kind).toBe("ok");

    // 3. Realizar rodízio entre posições (Dianteiro Esquerdo <-> Dianteiro Direito)
    const rotationEvent = fallbackCreateTireEvent(COMPANY_ID, tire1Id, {
      type: "rotation",
      description: "Rodízio preventivo entre lados do eixo dianteiro",
      occurredAt: "2026-05-01",
      odometerKm: 30000,
      targetPosition: "Dianteiro Direito",
    });
    expect(rotationEvent.kind).toBe("ok");

    const afterRotation = fallbackListTires(COMPANY_ID).filter((t) => t.vehicleId === vehicle.id);
    const t1Rotated = afterRotation.find((t) => t.id === tire1Id);
    const t2Rotated = afterRotation.find((t) => t.id === tire2Id);
    expect(t1Rotated?.position).toBe("Dianteiro Direito");
    expect(t2Rotated?.position).toBe("Dianteiro Esquerdo");
    expect(t1Rotated?.usageKm).toBe(20000); // 30000 - 10000
    expect(t2Rotated?.events.some((e) => e.type === "rotation")).toBe(true);

    // 2. Substituir pneu 1 (agora em Dianteiro Direito) por um pneu novo (pneu 3)
    const install3 = fallbackCreateTire(COMPANY_ID, {
      vehicleId: vehicle.id,
      position: "Dianteiro Direito",
      brand: "Bridgestone",
      model: "R268",
      size: "295/80 R22.5",
      serialCode: "FOGO-1003",
      expectedLifeKm: 70000,
      installedAt: "2026-06-01",
      installedOdometerKm: 40000,
    });
    expect(install3.kind).toBe("ok");
    if (install3.kind !== "ok") return;
    const tire3Id = install3.id;

    // 6 & 7. Consultar histórico permanente do pneu removido (recarregando a lista)
    const reloaded = fallbackListTires(COMPANY_ID).filter((t) => t.vehicleId === vehicle.id);
    const removedTire1 = reloaded.find((t) => t.id === tire1Id);
    const activeTire3 = reloaded.find((t) => t.id === tire3Id);

    expect(removedTire1).toBeDefined();
    expect(removedTire1?.removedAt).toBe("2026-06-01");
    expect(removedTire1?.removedOdometerKm).toBe(40000);
    expect(removedTire1?.usageKm).toBe(30000); // 40000 - 10000
    expect(removedTire1?.events.map((e) => e.type)).toEqual([
      "installation",
      "repair",
      "rotation",
      "replacement",
    ]);

    expect(activeTire3).toBeDefined();
    expect(activeTire3?.removedAt).toBeNull();
    expect(activeTire3?.usageKm).toBe(0);

    // 8. Garantir que não existem duplicidades: apenas 1 pneu ativo por posição e 3 registros totais distintos
    expect(reloaded.length).toBe(3);
    const activeInVehicle = reloaded.filter((t) => t.removedAt === null);
    expect(activeInVehicle.length).toBe(2);
    const uniqueActivePositions = new Set(activeInVehicle.map((t) => t.position));
    expect(uniqueActivePositions.size).toBe(2);
  });
});
